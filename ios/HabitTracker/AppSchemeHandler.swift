import Foundation
import WebKit

/// Serves static web assets over the custom `app://localhost/` scheme.
/// Priority:
/// 1. `Documents/web/<path>` when `Documents/web/.complete` marker exists (OTA-updated UI).
/// 2. Embedded `Bundle.main` resource directory `web/<path>`.
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "app"
    static let completeMarkerName = ".complete"

    private static let mimeTypes: [String: String] = [
        "html": "text/html; charset=utf-8",
        "js": "application/javascript; charset=utf-8",
        "mjs": "application/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "svg": "image/svg+xml",
        "json": "application/json; charset=utf-8",
        "png": "image/png",
        "ico": "image/x-icon",
        "woff2": "font/woff2",
    ]

    private let documentsWebDirectory: URL
    private let bundleWebDirectory: URL?

    override init() {
        let documentsURL = FileManager.default.urls(
            for: .documentDirectory,
            in: .userDomainMask
        )[0]
        self.documentsWebDirectory = documentsURL.appendingPathComponent("web", isDirectory: true)
        self.bundleWebDirectory = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true)
        super.init()
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            respondNotFound(task: urlSchemeTask, url: URL(string: "app://localhost/")!)
            return
        }

        let relativePath = normalizedRelativePath(from: url)
        guard isSafeRelativePath(relativePath) else {
            respondStatus(task: urlSchemeTask, url: url, statusCode: 403, body: Data("Forbidden".utf8))
            return
        }

        guard let fileURL = resolveFileURL(relativePath: relativePath),
              let data = try? Data(contentsOf: fileURL) else {
            respondNotFound(task: urlSchemeTask, url: url)
            return
        }

        let ext = fileURL.pathExtension.lowercased()
        let contentType = Self.mimeTypes[ext] ?? "application/octet-stream"
        let headers: [String: String] = [
            "Content-Type": contentType,
            "Content-Length": String(data.count),
            "Cache-Control": "no-cache",
        ]

        if let response = HTTPURLResponse(
            url: url,
            statusCode: 200,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(data)
            urlSchemeTask.didFinish()
        } else {
            respondStatus(task: urlSchemeTask, url: url, statusCode: 500, body: Data("Internal Error".utf8))
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // File loads complete synchronously inside start(_:).
    }

    private func normalizedRelativePath(from url: URL) -> String {
        var path = url.path
        while path.hasPrefix("/") {
            path.removeFirst()
        }
        if path.isEmpty {
            return "index.html"
        }
        return path
    }

    private func isSafeRelativePath(_ path: String) -> Bool {
        if path.isEmpty || path.contains("\0") || path.contains("\\") {
            return false
        }
        let segments = path.split(separator: "/", omittingEmptySubsequences: false)
        return !segments.contains("..")
    }

    private func resolveFileURL(relativePath: String) -> URL? {
        let fm = FileManager.default
        let markerURL = documentsWebDirectory.appendingPathComponent(Self.completeMarkerName)

        // 1. Check OTA bundle in Documents/web/ only if .complete marker exists
        if fm.fileExists(atPath: markerURL.path) {
            if let candidate = safeJoin(base: documentsWebDirectory, relativePath: relativePath),
               fm.fileExists(atPath: candidate.path) {
                return candidate
            }
        }

        // 2. Fallback to embedded Resources/web/ in app bundle
        if let bundleRoot = bundleWebDirectory,
           let candidate = safeJoin(base: bundleRoot, relativePath: relativePath),
           fm.fileExists(atPath: candidate.path) {
            return candidate
        }

        return nil
    }

    private func safeJoin(base: URL, relativePath: String) -> URL? {
        let resolvedBase = base.standardizedFileURL.path
        let candidate = base.appendingPathComponent(relativePath).standardizedFileURL
        let prefix = resolvedBase.hasSuffix("/") ? resolvedBase : resolvedBase + "/"
        guard candidate.path.hasPrefix(prefix) else {
            return nil
        }
        return candidate
    }

    private func respondNotFound(task: WKURLSchemeTask, url: URL) {
        respondStatus(task: task, url: url, statusCode: 404, body: Data("Not Found".utf8))
    }

    private func respondStatus(task: WKURLSchemeTask, url: URL, statusCode: Int, body: Data) {
        let headers: [String: String] = [
            "Content-Type": "text/plain; charset=utf-8",
            "Content-Length": String(body.count),
        ]
        if let response = HTTPURLResponse(
            url: url,
            statusCode: statusCode,
            httpVersion: "HTTP/1.1",
            headerFields: headers
        ) {
            task.didReceive(response)
            task.didReceive(body)
        }
        task.didFinish()
    }
}
