import UIKit
import WebKit

final class MainViewController: UIViewController, WKNavigationDelegate {
    private var webView: WKWebView!
    private let nativeBridge = NativeBridge()
    private let schemeHandler = AppSchemeHandler()
    private weak var contentController: WKUserContentController?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 241.0 / 255.0, green: 245.0 / 255.0, blue: 249.0 / 255.0, alpha: 1.0)

        let controller = WKUserContentController()
        controller.addUserScript(nativeBridge.makeUserScript())
        controller.add(WeakScriptMessageHandler(target: nativeBridge), name: NativeBridge.handlerName)
        self.contentController = controller

        let config = WKWebViewConfiguration()
        config.userContentController = controller
        config.setURLSchemeHandler(schemeHandler, forURLScheme: AppSchemeHandler.scheme)
        config.allowsInlineMediaPlayback = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.isOpaque = true
        webView.backgroundColor = view.backgroundColor
        webView.scrollView.backgroundColor = view.backgroundColor
        // Web CSS handles env(safe-area-inset-top/bottom) with viewport-fit=cover
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = true

        view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        self.webView = webView
        nativeBridge.webView = webView
        nativeBridge.onReloadRequired = { [weak self] in
            self?.loadApp()
        }

        loadApp()
    }

    deinit {
        contentController?.removeScriptMessageHandler(forName: NativeBridge.handlerName)
    }

    private func loadApp() {
        guard let url = URL(string: "app://localhost/index.html") else {
            return
        }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
        webView.load(request)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        if url.scheme == AppSchemeHandler.scheme || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
            decisionHandler(.allow)
            return
        }

        if navigationAction.navigationType == .linkActivated,
           (url.scheme == "http" || url.scheme == "https") {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
            return
        }

        decisionHandler(.allow)
    }
}
