import UIKit
import MultipeerConnectivity

/// 가까이 있는 아이폰끼리 잇는다(와이파이·블루투스, 인터넷 필요 없음). 모두에게 같은 글을 보내고 받는 일만 하고, 방과 판 진행은 www/js/net.js 가 맡는다.
final class Nearby: NSObject {
    var onText: ((String) -> Void)?

    private static let service = "poker3d"                          // Info.plist 의 NSBonjourServices 와 같아야 한다
    private static let limit = 16 * 1024
    private let key = UUID().uuidString                             // 둘 중 이 값이 큰 쪽만 초대한다(서로 초대해 엇갈리지 않게)
    private let me = MCPeerID(displayName: String(UUID().uuidString.prefix(8)))      // 기기 이름은 밖에 알리지 않는다
    private var session: MCSession?
    private var advertiser: MCNearbyServiceAdvertiser?
    private var browser: MCNearbyServiceBrowser?
    private var found: [MCPeerID: String] = [:]
    private var timer: Timer?
    private var wanted = false

    // 아래 함수들은 모두 메인 스레드에서 부른다
    func start() {
        wanted = true
        guard session == nil else { return }
        let session = MCSession(peer: me, securityIdentity: nil, encryptionPreference: .required)
        session.delegate = self
        self.session = session
        let advertiser = MCNearbyServiceAdvertiser(peer: me, discoveryInfo: ["k": key], serviceType: Self.service)
        advertiser.delegate = self
        advertiser.startAdvertisingPeer()
        self.advertiser = advertiser
        let browser = MCNearbyServiceBrowser(peer: me, serviceType: Self.service)
        browser.delegate = self
        browser.startBrowsingForPeers()
        self.browser = browser
        timer = Timer.scheduledTimer(withTimeInterval: 6, repeats: true) { [weak self] _ in self?.inviteAll() }
    }

    func send(_ text: String) {
        guard let session = session, !session.connectedPeers.isEmpty, let data = text.data(using: .utf8), data.count <= Self.limit else { return }
        try? session.send(data, toPeers: session.connectedPeers, with: .reliable)
    }

    func pause() {
        timer?.invalidate(); timer = nil
        advertiser?.stopAdvertisingPeer(); advertiser = nil
        browser?.stopBrowsingForPeers(); browser = nil
        session?.disconnect(); session = nil
        found.removeAll()
    }

    func resume() { if wanted { start() } }

    /// 찾았는데 아직 이어지지 않은 기기를 초대한다. 끊겨도 6 초마다 다시 시도한다
    private func inviteAll() {
        guard let session = session, let browser = browser else { return }
        for (peer, other) in found where key > other && !session.connectedPeers.contains(peer) {
            browser.invitePeer(peer, to: session, withContext: nil, timeout: 5)
        }
    }
}

extension Nearby: MCNearbyServiceBrowserDelegate {
    func browser(_ browser: MCNearbyServiceBrowser, foundPeer peer: MCPeerID, withDiscoveryInfo info: [String: String]?) {
        DispatchQueue.main.async {
            guard browser === self.browser, let other = info?["k"] else { return }
            self.found[peer] = other
            self.inviteAll()
        }
    }

    func browser(_ browser: MCNearbyServiceBrowser, lostPeer peer: MCPeerID) {
        DispatchQueue.main.async { if browser === self.browser { self.found[peer] = nil } }
    }

    func browser(_ browser: MCNearbyServiceBrowser, didNotStartBrowsingForPeers error: Error) {}
}

extension Nearby: MCNearbyServiceAdvertiserDelegate {
    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didReceiveInvitationFromPeer peer: MCPeerID,
                    withContext context: Data?, invitationHandler: @escaping (Bool, MCSession?) -> Void) {
        DispatchQueue.main.async {
            let session = advertiser === self.advertiser ? self.session : nil
            let room = (session?.connectedPeers.count ?? .max) < kMCSessionMaximumNumberOfPeers - 1
            invitationHandler(session != nil && room, session)
        }
    }

    func advertiser(_ advertiser: MCNearbyServiceAdvertiser, didNotStartAdvertisingPeer error: Error) {}
}

extension Nearby: MCSessionDelegate {
    func session(_ session: MCSession, didReceive data: Data, fromPeer peer: MCPeerID) {
        guard data.count <= Self.limit, let text = String(data: data, encoding: .utf8) else { return }
        DispatchQueue.main.async { if session === self.session { self.onText?(text) } }
    }

    func session(_ session: MCSession, peer: MCPeerID, didChange state: MCSessionState) {}
    func session(_ session: MCSession, didReceive stream: InputStream, withName name: String, fromPeer peer: MCPeerID) {}
    func session(_ session: MCSession, didStartReceivingResourceWithName name: String, fromPeer peer: MCPeerID, with progress: Progress) {}
    func session(_ session: MCSession, didFinishReceivingResourceWithName name: String, fromPeer peer: MCPeerID, at url: URL?, withError error: Error?) {}
}
