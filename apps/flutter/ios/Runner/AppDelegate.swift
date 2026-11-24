import Flutter
import HealthKit
import UIKit
import workmanager_apple

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let health = HKHealthStore()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // The hourly background sync (BGAppRefreshTask) runs in its own engine, which needs the plugins too.
    WorkmanagerPlugin.setPluginRegistrantCallback { registry in
      GeneratedPluginRegistrant.register(with: registry)
    }
    WorkmanagerPlugin.registerPeriodicTask(withIdentifier: "app.hearth.dashboard.sync", earliestBeginInSeconds: 3600)
    watchSteps()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
  }

  /// HealthKit wakes the app (at most hourly) when new steps arrive; that runs one sync through the same Dart job as
  /// the hourly refresh, never more than once in 50 minutes. Set up at every launch, as HealthKit requires.
  private func watchSteps() {
    guard HKHealthStore.isHealthDataAvailable() else { return }
    let steps = HKQuantityType(.stepCount)
    health.getRequestStatusForAuthorization(toShare: [], read: [steps]) { status, _ in
      // Before the Health sheet was shown there is nothing to watch.
      guard status == .unnecessary else { return }
      let query = HKObserverQuery(sampleType: steps, predicate: nil) { _, done, error in
        defer { done() }
        guard error == nil else { return }
        let defaults = UserDefaults.standard
        let now = Date().timeIntervalSince1970
        guard now - defaults.double(forKey: "pd.healthWakeAt") > 50 * 60 else { return }
        defaults.set(now, forKey: "pd.healthWakeAt")
        DispatchQueue.main.async {
          var task = UIBackgroundTaskIdentifier.invalid
          task = UIApplication.shared.beginBackgroundTask(withName: "pd-health-sync") {
            UIApplication.shared.endBackgroundTask(task)
          }
          WorkmanagerPlugin.startOneOffTask(identifier: "health-observer", taskIdentifier: task, inputData: nil, delaySeconds: 0)
        }
      }
      self.health.execute(query)
      self.health.enableBackgroundDelivery(for: steps, frequency: .hourly) { _, _ in }
    }
  }
}
