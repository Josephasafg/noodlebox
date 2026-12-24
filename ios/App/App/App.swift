import SwiftUI
import Capacitor

@main
struct CapacitorApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    var body: some Scene {
        WindowGroup {
            // Under the notch and home indicator, which the page pads itself clear
            // of, but not under the keyboard: the web view shrinks to the space
            // above it, instead of iOS sliding the whole page up.
            CapacitorView()
                .ignoresSafeArea(.container)
                .background(Color("LaunchBackground").ignoresSafeArea())
                .onOpenURL { url in
                    SceneDelegateProxy.shared.handle(openURL: url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    SceneDelegateProxy.shared.handle(userActivity: activity)
                }
        }
    }
}
