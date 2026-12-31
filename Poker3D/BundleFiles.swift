import Foundation
import WebKit
import UniformTypeIdentifiers

/// 앱 안의 www 폴더를 poker://app/… 주소로 내준다. file:// 과 달리 fetch 와 저장 공간(localStorage)이 정상으로 된다.
final class BundleFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "poker"
    private let root = Bundle.main.bundleURL.appendingPathComponent("www", isDirectory: true).standardizedFileURL

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file, options: .mappedIfSafe) else {
            reply(task, url, status: 404, type: "text/plain", data: Data())
            return
        }
        reply(task, url, status: 200, type: Self.type(of: file), data: data)
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}      // 내어 줄 것은 start 안에서 이미 다 보냈다

    private func reply(_ task: WKURLSchemeTask, _ url: URL, status: Int, type: String, data: Data) {
        let headers = ["Content-Type": type, "Content-Length": String(data.count)]
        task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!)
        task.didReceive(data)
        task.didFinish()
    }

    private static func type(of file: URL) -> String {
        switch file.pathExtension {
        case "html": return "text/html; charset=utf-8"
        case "js": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "woff2": return "font/woff2"
        default: return UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}
