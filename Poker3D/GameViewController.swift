import UIKit
import WebKit

/// 게임 화면. 앱 안의 www 폴더를 poker://app/ 주소로 열고, 진동 · 근처 연결 · 계정(로그인, 온라인)을 이어 준다.
final class GameViewController: UIViewController {
    let nearby = Nearby()
    let account = Account()
    private var web: WKWebView!
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let medium = UIImpactFeedbackGenerator(style: .medium)

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .bottom }      // 카드를 밀어 올리다 홈으로 나가지 않게

    /// 웹의 navigator.vibrate 는 아이폰에 없으므로 진동으로 이어 주고, 내 단추를 누를 때도 가볍게 울린다
    private static let bridge = """
    (() => {
      const tap = k => webkit.messageHandlers.haptic.postMessage(k);
      try { Object.defineProperty(navigator, 'vibrate', { value: () => { tap('medium'); return true; } }); } catch (e) {}
      addEventListener('click', e => { if (e.target.closest && e.target.closest('#actions button, #bjActs button')) tap('light'); }, true);
    })();
    """

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 0.051, green: 0.039, blue: 0.035, alpha: 1)

        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleFiles(), forURLScheme: BundleFiles.scheme)
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addUserScript(
            WKUserScript(source: Self.bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let firebase = Account.script() {                        // 온라인 설정이 있으면 페이지보다 먼저 알려 준다
            config.userContentController.addUserScript(
                WKUserScript(source: firebase, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let handler = WeakHandler(self)
        config.userContentController.add(handler, name: "haptic")
        config.userContentController.add(handler, name: "near")
        config.userContentController.add(handler, name: "auth")
        config.userContentController.add(handler, name: "http")
        config.userContentController.add(handler, name: "share")

        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = view.backgroundColor
        web.scrollView.backgroundColor = view.backgroundColor
        web.scrollView.isScrollEnabled = false
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never      // 안전 영역은 페이지가 스스로 비켜 간다
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        view.addSubview(web)
        account.web = web

        nearby.onText = { [weak self] text in
            self?.web.callAsyncJavaScript("if (window.nearMessage) window.nearMessage(text)",
                                          arguments: ["text": text], in: nil, in: .page, completionHandler: nil)
        }
        load()
    }

    private func load() {
        web.load(URLRequest(url: URL(string: "\(BundleFiles.scheme)://app/index.html")!))
    }

    fileprivate func receive(_ message: WKScriptMessage) {
        switch message.name {
        case "haptic":
            ((message.body as? String) == "medium" ? medium : light).impactOccurred()
        case "near":
            guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
            if cmd == "start" { nearby.start() }
            if cmd == "send", let text = body["text"] as? String { nearby.send(text) }
        case "auth", "http":
            account.handle(message.name, message.body)
        case "share":                                                // 방 코드·친구 코드를 다른 앱(메시지, 카카오톡 등)으로 보낸다
            guard let text = message.body as? String, !text.isEmpty, text.count <= 300, presentedViewController == nil else { return }
            let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            sheet.popoverPresentationController?.sourceView = view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            sheet.popoverPresentationController?.permittedArrowDirections = []
            present(sheet, animated: true)
        default:
            break
        }
    }
}

extension GameViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url, let scheme = url.scheme else { return .cancel }
        if [BundleFiles.scheme, "about", "blob"].contains(scheme) { return .allow }
        if scheme == "https" { _ = await UIApplication.shared.open(url) }      // 바깥 링크는 사파리로
        return .cancel
    }

    /// 메모리가 모자라 화면이 꺼졌으면 다시 연다(칩과 설정은 저장되어 있다)
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { load() }
}

/// WKUserContentController 는 받는 쪽을 강하게 붙잡으므로 사이에 하나를 둔다
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    private weak var owner: GameViewController?
    init(_ owner: GameViewController) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        owner?.receive(message)
    }
}
