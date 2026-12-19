import Foundation
import WebKit

/// Weak proxy to prevent retain cycles between WKUserContentController and NativeBridge.
final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WKScriptMessageHandler?

    init(target: WKScriptMessageHandler) {
        self.target = target
        super.init()
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Bridges JS calls on `window.NativeBridge` to native Swift APIs (disk DB, notifications, OTA UI).
/// Method names and payload contracts strictly match `frontend/src/storage/nativeBridge.ts`
/// and SPEC section 6.2.
final class NativeBridge: NSObject, WKScriptMessageHandler {
    static let handlerName = "nativeBridge"

    /// Injected at `.atDocumentStart` before any web bundle script executes.
    static let userScriptSource: String = """
    (function() {
      var callbacks = Object.create(null);
      var counter = 0;

      window.__nativeBridgeResolve = function(callbackId, ok, dataOrError) {
        var entry = callbacks[callbackId];
        if (!entry) return;
        delete callbacks[callbackId];
        if (ok) {
          entry.resolve(dataOrError);
        } else {
          var message = typeof dataOrError === 'string'
            ? dataOrError
            : (dataOrError && dataOrError.error) || 'NativeBridge error';
          entry.reject(new Error(message));
        }
      };

      function invoke(method, payload) {
        return new Promise(function(resolve, reject) {
          counter += 1;
          var callbackId = 'nb_' + counter + '_' + Date.now();
          callbacks[callbackId] = { resolve: resolve, reject: reject };
          try {
            window.webkit.messageHandlers.nativeBridge.postMessage({
              callbackId: callbackId,
              method: method,
              payload: payload
            });
          } catch (err) {
            delete callbacks[callbackId];
            reject(err);
          }
        });
      }

      window.NativeBridge = {
        isNative: true,
        loadDB: function() {
          return invoke('loadDB', null);
        },
        saveDB: function(json) {
          return invoke('saveDB', json);
        },
        syncNotifications: function(items) {
          return invoke('syncNotifications', items);
        },
        updateUI: function(serverBaseUrl) {
          return invoke('updateUI', serverBaseUrl);
        }
      };
    })();
    """

    weak var webView: WKWebView?
    var onReloadRequired: (() -> Void)?

    private let dbFileURL: URL
    private let diskQueue = DispatchQueue(label: "local.habitlan.dbdisk", qos: .userInitiated)
    private let notificationManager: NotificationManager
    private let bundleUpdater: UIBundleUpdater

    override init() {
        let documentsURL = FileManager.default.urls(
            for: .documentDirectory,
            in: .userDomainMask
        )[0]
        self.dbFileURL = documentsURL.appendingPathComponent("db.json")
        self.notificationManager = NotificationManager()
        self.bundleUpdater = UIBundleUpdater()
        super.init()
    }

    func makeUserScript() -> WKUserScript {
        return WKUserScript(
            source: Self.userScriptSource,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.handlerName,
              let body = message.body as? [String: Any],
              let callbackId = body["callbackId"] as? String,
              let method = body["method"] as? String else {
            return
        }

        let payload = body["payload"]

        switch method {
        case "loadDB":
            handleLoadDB(callbackId: callbackId)
        case "saveDB":
            handleSaveDB(callbackId: callbackId, payload: payload)
        case "syncNotifications":
            handleSyncNotifications(callbackId: callbackId, payload: payload)
        case "updateUI":
            handleUpdateUI(callbackId: callbackId, payload: payload)
        default:
            resolve(callbackId: callbackId, ok: false, value: "Unknown method: \(method)")
        }
    }

    private func handleLoadDB(callbackId: String) {
        diskQueue.async { [weak self] in
            guard let self = self else { return }
            let fm = FileManager.default
            guard fm.fileExists(atPath: self.dbFileURL.path) else {
                self.resolve(callbackId: callbackId, ok: true, value: nil)
                return
            }
            do {
                let text = try String(contentsOf: self.dbFileURL, encoding: .utf8)
                self.resolve(callbackId: callbackId, ok: true, value: text)
            } catch {
                self.resolve(callbackId: callbackId, ok: false, value: error.localizedDescription)
            }
        }
    }

    private func handleSaveDB(callbackId: String, payload: Any?) {
        guard let json = payload as? String else {
            resolve(callbackId: callbackId, ok: false, value: "saveDB expects JSON string")
            return
        }

        diskQueue.async { [weak self] in
            guard let self = self else { return }
            do {
                let data = Data(json.utf8)
                try data.write(to: self.dbFileURL, options: [.atomic])
                self.resolve(callbackId: callbackId, ok: true, value: ["ok": true])
            } catch {
                self.resolve(callbackId: callbackId, ok: false, value: error.localizedDescription)
            }
        }
    }

    private func handleSyncNotifications(callbackId: String, payload: Any?) {
        guard let rawItems = payload as? [[String: Any]] else {
            resolve(
                callbackId: callbackId,
                ok: true,
                value: ["ok": false, "granted": false, "scheduled": 0]
            )
            return
        }

        var items: [NotificationItem] = []
        items.reserveCapacity(rawItems.count)

        for dict in rawItems {
            guard let id = dict["id"] as? String,
                  let title = dict["title"] as? String,
                  let body = dict["body"] as? String,
                  let hourNum = dict["hour"] as? NSNumber,
                  let minuteNum = dict["minute"] as? NSNumber else {
                continue
            }

            var weekdays: [Int]?
            if let rawWeekdays = dict["weekdays"] as? [NSNumber] {
                weekdays = rawWeekdays.map { $0.intValue }
            } else {
                weekdays = nil
            }

            items.append(
                NotificationItem(
                    id: id,
                    title: title,
                    body: body,
                    hour: hourNum.intValue,
                    minute: minuteNum.intValue,
                    weekdays: weekdays
                )
            )
        }

        notificationManager.syncNotifications(items: items) { [weak self] ok, granted, scheduled in
            self?.resolve(
                callbackId: callbackId,
                ok: true,
                value: [
                    "ok": ok,
                    "granted": granted,
                    "scheduled": scheduled,
                ]
            )
        }
    }

    private func handleUpdateUI(callbackId: String, payload: Any?) {
        guard let serverBaseUrl = payload as? String else {
            resolve(
                callbackId: callbackId,
                ok: true,
                value: ["ok": false, "error": "Адрес сервера не указан"]
            )
            return
        }

        bundleUpdater.updateUI(
            serverBaseUrl: serverBaseUrl,
            onReloadRequired: { [weak self] in
                self?.onReloadRequired?()
            },
            completion: { [weak self] result in
                self?.resolve(callbackId: callbackId, ok: true, value: result)
            }
        )
    }

    private func resolve(callbackId: String, ok: Bool, value: Any?) {
        let safeValue: Any = value ?? NSNull()
        let args: [Any] = [callbackId, ok, safeValue]
        guard let data = try? JSONSerialization.data(withJSONObject: args, options: []),
              let jsonArgs = String(data: data, encoding: .utf8) else {
            return
        }

        let js = "window.__nativeBridgeResolve && window.__nativeBridgeResolve.apply(null, \(jsonArgs));"

        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}
