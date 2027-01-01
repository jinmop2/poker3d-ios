import UIKit
import WebKit
import AuthenticationServices
import CryptoKit

/// 계정과 온라인(www/js/cloud.js 의 짝). 하는 일은 셋뿐이다:
///  · 앱에 넣은 Firebase 설정을 페이지에 알려 준다(window.P3D_FB)
///  · Apple · Google 로그인 창을 띄우고, 받은 id_token 을 페이지에 돌려준다(계정으로 바꾸는 일은 페이지가 한다)
///  · 페이지가 직접 보내지 못하는 요청을 대신 보낸다(구글·Firebase 주소로만)
/// 답은 모두 페이지의 window.nativeReply(id, {...}) 로 간다.
final class Account: NSObject {
    weak var web: WKWebView?
    private var appleID: Int?
    private var appleController: ASAuthorizationController?
    private var webSession: ASWebAuthenticationSession?

    // MARK: 설정

    /// Xcode 로 넣은 GoogleService-Info.plist 가 있으면 그것, 없으면 Firebase.plist 에 적은 값. 비어 있으면 온라인 기능은 꺼진다
    static func config() -> [String: String]? {
        for name in ["GoogleService-Info", "Firebase"] {
            guard let url = Bundle.main.url(forResource: name, withExtension: "plist"),
                  let dict = NSDictionary(contentsOf: url) as? [String: Any],
                  let key = dict["API_KEY"] as? String, !key.isEmpty,
                  let db = dict["DATABASE_URL"] as? String, db.hasPrefix("https://") else { continue }
            var out: [String: String] = ["apiKey": key, "db": db]
            if let client = dict["CLIENT_ID"] as? String, !client.isEmpty { out["clientId"] = client }
            return out
        }
        return nil
    }

    /// 페이지가 열리기 전에 넣을 한 줄
    static func script() -> String? {
        guard let config = config(),
              let data = try? JSONSerialization.data(withJSONObject: config, options: []),
              let json = String(data: data, encoding: .utf8) else { return nil }
        return "window.P3D_FB = \(json);"
    }

    // MARK: 페이지에서 온 부탁

    func handle(_ name: String, _ body: Any) {
        guard let body = body as? [String: Any], let id = (body["id"] as? NSNumber)?.intValue else { return }
        let text: (String) -> String = { (body[$0] as? String) ?? "" }
        if name == "http" {
            http(id: id, method: text("method"), url: text("url"), body: text("body"), type: text("type"))
        } else if text("kind") == "apple" {
            apple(id: id, nonce: text("nonce"))
        } else if text("kind") == "google" {
            google(id: id, client: text("client"))
        } else {
            reply(id, ["error": "none"])
        }
    }

    private func reply(_ id: Int, _ result: [String: Any]) {
        DispatchQueue.main.async { [weak self] in
            self?.web?.callAsyncJavaScript("if (window.nativeReply) window.nativeReply(id, result)",
                                           arguments: ["id": id, "result": result], in: nil, in: .page, completionHandler: nil)
        }
    }

    // MARK: Apple 로 로그인

    private func apple(id: Int, nonce: String) {
        guard appleID == nil else { reply(id, ["error": "busy"]); return }
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = []                                // 이름·메일은 받지 않는다
        if !nonce.isEmpty { request.nonce = nonce }
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        appleID = id
        appleController = controller
        controller.performRequests()
    }

    // MARK: Google 로 로그인 (SDK 없이: 시스템 로그인 창 + PKCE)

    private func google(id: Int, client: String) {
        guard webSession == nil else { reply(id, ["error": "busy"]); return }
        guard client.hasSuffix(".apps.googleusercontent.com") else { reply(id, ["error": "config"]); return }
        let scheme = client.components(separatedBy: ".").reversed().joined(separator: ".")      // com.googleusercontent.apps.…
        let redirect = scheme + ":/oauthredirect"
        let verifier = Account.random(48)
        let challenge = Account.base64url(Data(SHA256.hash(data: Data(verifier.utf8))))
        let state = Account.random(16)
        var parts = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        parts.queryItems = [
            URLQueryItem(name: "client_id", value: client),
            URLQueryItem(name: "redirect_uri", value: redirect),
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "scope", value: "openid"),           // 계정을 알아볼 번호만. 이름·메일은 받지 않는다
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
            URLQueryItem(name: "state", value: state),
        ]
        guard let url = parts.url else { reply(id, ["error": "fail"]); return }
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] back, error in
            guard let self = self else { return }
            self.webSession = nil
            let items = back.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
            let value: (String) -> String? = { name in items.first(where: { $0.name == name })?.value }
            guard value("state") == state, let code = value("code") else {
                let canceled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                self.reply(id, ["error": canceled ? "cancel" : "fail"])
                return
            }
            var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
            request.httpMethod = "POST"
            request.timeoutInterval = 15
            request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
            request.httpBody = Account.form(["client_id": client, "code": code, "code_verifier": verifier,
                                             "redirect_uri": redirect, "grant_type": "authorization_code"])
            URLSession.shared.dataTask(with: request) { [weak self] data, _, _ in
                let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0, options: []) } as? [String: Any]
                if let token = json?["id_token"] as? String { self?.reply(id, ["token": token]) } else { self?.reply(id, ["error": "fail"]) }
            }.resume()
        }
        session.presentationContextProvider = self
        webSession = session
        if !session.start() { webSession = nil; reply(id, ["error": "fail"]) }
    }

    // MARK: 대신 보내기

    /// 페이지 대신 보내 주는 곳은 딱 세 군데: 로그인, 토큰 갱신, 그리고 설정 파일에 적힌 이 앱의 데이터베이스
    private static let hosts: [String] = {
        var list = ["identitytoolkit.googleapis.com", "securetoken.googleapis.com"]
        if let db = Account.config()?["db"], let host = URL(string: db)?.host { list.append(host) }
        return list
    }()
    private static let methods = ["GET", "POST", "PUT", "PATCH", "DELETE"]

    private func http(id: Int, method: String, url: String, body: String, type: String) {
        guard let target = URL(string: url), target.scheme == "https", let host = target.host,
              Account.hosts.contains(host),
              Account.methods.contains(method) else { reply(id, ["status": 0, "text": ""]); return }
        var request = URLRequest(url: target)
        request.httpMethod = method
        request.timeoutInterval = 12
        if !body.isEmpty {
            request.httpBody = body.data(using: .utf8)
            request.setValue(type.isEmpty ? "application/json" : type, forHTTPHeaderField: "Content-Type")
        }
        if let bundle = Bundle.main.bundleIdentifier { request.setValue(bundle, forHTTPHeaderField: "X-Ios-Bundle-Identifier") }
        URLSession.shared.dataTask(with: request) { [weak self] data, response, _ in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            self?.reply(id, ["status": status, "text": text])
        }.resume()
    }

    // MARK: 도우미

    private static func random(_ count: Int) -> String {
        let letters = Array("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
        var out = ""
        for _ in 0..<count { out.append(letters[Int.random(in: 0..<letters.count)]) }      // Int.random 은 시스템의 안전한 난수를 쓴다
        return out
    }

    private static func base64url(_ data: Data) -> String {
        return data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func form(_ fields: [String: String]) -> Data {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        let pairs = fields.map { key, value in key + "=" + (value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "") }
        return pairs.joined(separator: "&").data(using: .utf8) ?? Data()
    }
}

extension Account: ASAuthorizationControllerDelegate {
    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let id = appleID else { return }
        appleID = nil
        appleController = nil
        if let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
           let data = credential.identityToken, let token = String(data: data, encoding: .utf8) {
            let code = credential.authorizationCode.flatMap { String(data: $0, encoding: .utf8) } ?? ""      // 탈퇴할 때 애플 쪽 연결을 끊는 데 쓴다
            reply(id, ["token": token, "code": code])
        } else {
            reply(id, ["error": "fail"])
        }
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let id = appleID else { return }
        appleID = nil
        appleController = nil
        let canceled = (error as? ASAuthorizationError)?.code == .canceled
        reply(id, ["error": canceled ? "cancel" : "fail"])
    }
}

extension Account: ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        return web?.window ?? ASPresentationAnchor()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return web?.window ?? ASPresentationAnchor()
    }
}
