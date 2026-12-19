import CryptoKit
import Foundation

/// Downloads and verifies OTA UI bundles from `<serverBaseUrl>/api/ui-bundle/...`.
/// Writes into `Documents/web_tmp/`, validates SHA-256 of every file, writes `.complete`,
/// and atomically swaps into `Documents/web/`. On any error, deletes `web_tmp/` and leaves
/// `Documents/web/` completely untouched.
final class UIBundleUpdater {
    private struct BundleManifest: Decodable {
        let bundle_hash: String
        let files: [BundleFileEntry]
    }

    private struct BundleFileEntry: Decodable {
        let path: String
        let sha256: String
        let size: Int
    }

    private let session: URLSession
    private let documentsDirectory: URL
    private let queue = DispatchQueue(label: "local.habitlan.uibundleupdater", qos: .userInitiated)

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 15.0
        config.timeoutIntervalForResource = 60.0
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        self.session = URLSession(configuration: config)
        self.documentsDirectory = FileManager.default.urls(
            for: .documentDirectory,
            in: .userDomainMask
        )[0]
    }

    func updateUI(
        serverBaseUrl: String,
        onReloadRequired: @escaping () -> Void,
        completion: @escaping (_ result: [String: Any]) -> Void
    ) {
        queue.async { [weak self] in
            guard let self = self else {
                completion(["ok": false, "error": "Updater released"])
                return
            }

            let trimmed = serverBaseUrl
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .replacingOccurrences(of: "/+$", with: "", options: .regularExpression)

            guard !trimmed.isEmpty,
                  let manifestURL = URL(string: "\(trimmed)/api/ui-bundle/manifest.json") else {
                completion(["ok": false, "error": "Некорректный адрес сервера"])
                return
            }

            let manifestData: Data
            do {
                manifestData = try self.fetchSync(url: manifestURL)
            } catch {
                completion(["ok": false, "error": "Не удалось скачать manifest.json: \(error.localizedDescription)"])
                return
            }

            let manifest: BundleManifest
            do {
                manifest = try JSONDecoder().decode(BundleManifest.self, from: manifestData)
            } catch {
                completion(["ok": false, "error": "Некорректный формат manifest.json"])
                return
            }

            guard !manifest.files.isEmpty else {
                completion(["ok": false, "error": "Manifest не содержит файлов"])
                return
            }

            let fm = FileManager.default
            let webDir = self.documentsDirectory.appendingPathComponent("web", isDirectory: true)
            let tmpDir = self.documentsDirectory.appendingPathComponent("web_tmp", isDirectory: true)

            do {
                if fm.fileExists(atPath: tmpDir.path) {
                    try fm.removeItem(at: tmpDir)
                }
                try fm.createDirectory(at: tmpDir, withIntermediateDirectories: true)

                for entry in manifest.files {
                    guard self.isSafeRelativePath(entry.path) else {
                        throw UpdaterError.message("Недопустимый путь файла: \(entry.path)")
                    }
                    guard let fileURL = self.makeBundleFileURL(base: trimmed, relativePath: entry.path) else {
                        throw UpdaterError.message("Некорректный URL для \(entry.path)")
                    }

                    let fileData = try self.fetchSync(url: fileURL)
                    let actualHash = self.sha256Hex(of: fileData)
                    if actualHash != entry.sha256.lowercased() {
                        throw UpdaterError.message("Не совпал SHA-256 для \(entry.path)")
                    }

                    let destination = try self.safeDestination(in: tmpDir, relativePath: entry.path)
                    let parentDir = destination.deletingLastPathComponent()
                    try fm.createDirectory(at: parentDir, withIntermediateDirectories: true)
                    try fileData.write(to: destination, options: [.atomic])
                }

                // Mark staging directory complete before swapping
                let completeMarker = tmpDir.appendingPathComponent(AppSchemeHandler.completeMarkerName)
                try Data("ok".utf8).write(to: completeMarker, options: [.atomic])

                try self.swapDirectories(webDir: webDir, tmpDir: tmpDir, fm: fm)

                completion([
                    "ok": true,
                    "bundleHash": manifest.bundle_hash,
                ])

                // Trigger WKWebView reload shortly after returning the Promise result to JS
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    onReloadRequired()
                }
            } catch {
                // Rollback: remove incomplete staging dir, leave Documents/web/ untouched
                try? fm.removeItem(at: tmpDir)
                let message = (error as? UpdaterError)?.description ?? error.localizedDescription
                completion(["ok": false, "error": message])
            }
        }
    }

    private func swapDirectories(webDir: URL, tmpDir: URL, fm: FileManager) throws {
        if fm.fileExists(atPath: webDir.path) {
            let backupDir = documentsDirectory.appendingPathComponent("web_backup", isDirectory: true)
            if fm.fileExists(atPath: backupDir.path) {
                try? fm.removeItem(at: backupDir)
            }
            try fm.moveItem(at: webDir, to: backupDir)
            do {
                try fm.moveItem(at: tmpDir, to: webDir)
                try? fm.removeItem(at: backupDir)
            } catch {
                // Restore previous working bundle if move fails
                try? fm.moveItem(at: backupDir, to: webDir)
                throw error
            }
        } else {
            try fm.moveItem(at: tmpDir, to: webDir)
        }
    }

    private func fetchSync(url: URL) throws -> Data {
        let semaphore = DispatchSemaphore(value: 0)
        var resultData: Data?
        var resultError: Error?

        let task = session.dataTask(with: url) { data, response, error in
            defer { semaphore.signal() }
            if let error = error {
                resultError = error
                return
            }
            guard let httpResponse = response as? HTTPURLResponse else {
                resultError = UpdaterError.message("Нет HTTP-ответа")
                return
            }
            guard (200...299).contains(httpResponse.statusCode) else {
                resultError = UpdaterError.message("HTTP \(httpResponse.statusCode)")
                return
            }
            guard let data = data else {
                resultError = UpdaterError.message("Пустой ответ от сервера")
                return
            }
            resultData = data
        }
        task.resume()
        semaphore.wait()

        if let error = resultError {
            throw error
        }
        guard let data = resultData else {
            throw UpdaterError.message("Не удалось получить данные")
        }
        return data
    }

    private func sha256Hex(of data: Data) -> String {
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    private func isSafeRelativePath(_ path: String) -> Bool {
        if path.isEmpty || path.hasPrefix("/") || path.contains("\0") || path.contains("\\") {
            return false
        }
        let segments = path.split(separator: "/", omittingEmptySubsequences: false)
        return !segments.contains("..") && !segments.contains("")
    }

    private func safeDestination(in root: URL, relativePath: String) throws -> URL {
        let resolvedRoot = root.standardizedFileURL.path
        let target = root.appendingPathComponent(relativePath).standardizedFileURL
        let prefix = resolvedRoot.hasSuffix("/") ? resolvedRoot : resolvedRoot + "/"
        guard target.path.hasPrefix(prefix) else {
            throw UpdaterError.message("Попытка выхода за пределы директории: \(relativePath)")
        }
        return target
    }

    private func makeBundleFileURL(base: String, relativePath: String) -> URL? {
        let allowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "?#"))
        let encodedSegments = relativePath
            .split(separator: "/")
            .map { String($0).addingPercentEncoding(withAllowedCharacters: allowed) ?? String($0) }
            .joined(separator: "/")
        return URL(string: "\(base)/api/ui-bundle/\(encodedSegments)")
    }

    private enum UpdaterError: Error, CustomStringConvertible {
        case message(String)

        var description: String {
            switch self {
            case .message(let text):
                return text
            }
        }
    }
}
