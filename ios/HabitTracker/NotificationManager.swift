import Foundation
import UserNotifications

struct NotificationItem {
    let id: String
    let title: String
    let body: String
    let hour: Int            // 0..23
    let minute: Int          // 0..59
    let weekdays: [Int]?     // ISO: 1=Пн..7=Вс, nil = ежедневно
}

/// Manages local repeating habit notifications on iOS 15+.
final class NotificationManager {
    private let center: UNUserNotificationCenter
    private let maxPendingNotifications = 64

    init(center: UNUserNotificationCenter = .current()) {
        self.center = center
    }

    /// Converts ISO weekday (1=Mon .. 7=Sun) to Apple Gregorian weekday (1=Sun, 2=Mon .. 7=Sat).
    /// Strictly follows SPEC section 6.2: `(isoWeekday % 7) + 1`.
    static func appleWeekday(fromISO isoWeekday: Int) -> Int {
        return (isoWeekday % 7) + 1
    }

    func syncNotifications(
        items: [NotificationItem],
        completion: @escaping (_ ok: Bool, _ granted: Bool, _ scheduled: Int) -> Void
    ) {
        center.requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] granted, error in
            guard let self = self else {
                DispatchQueue.main.async {
                    completion(false, false, 0)
                }
                return
            }

            if error != nil {
                DispatchQueue.main.async {
                    completion(false, false, 0)
                }
                return
            }

            self.center.removeAllPendingNotificationRequests()

            guard granted else {
                DispatchQueue.main.async {
                    completion(true, false, 0)
                }
                return
            }

            var requests: [UNNotificationRequest] = []
            requests.reserveCapacity(min(items.count, self.maxPendingNotifications))

            outer: for item in items {
                guard (0...23).contains(item.hour), (0...59).contains(item.minute) else {
                    continue
                }

                let content = UNMutableNotificationContent()
                content.title = item.title
                content.body = item.body
                content.sound = .default

                if let weekdays = item.weekdays, !weekdays.isEmpty {
                    let uniqueValidDays = Array(Set(weekdays.filter { (1...7).contains($0) })).sorted()
                    if uniqueValidDays.isEmpty {
                        var comps = DateComponents()
                        comps.hour = item.hour
                        comps.minute = item.minute
                        let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
                        let request = UNNotificationRequest(
                            identifier: "habit.\(item.id).daily",
                            content: content,
                            trigger: trigger
                        )
                        requests.append(request)
                        if requests.count >= self.maxPendingNotifications {
                            break outer
                        }
                    } else {
                        for isoWeekday in uniqueValidDays {
                            var comps = DateComponents()
                            comps.hour = item.hour
                            comps.minute = item.minute
                            comps.weekday = Self.appleWeekday(fromISO: isoWeekday)
                            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
                            let request = UNNotificationRequest(
                                identifier: "habit.\(item.id).wd.\(isoWeekday)",
                                content: content,
                                trigger: trigger
                            )
                            requests.append(request)
                            if requests.count >= self.maxPendingNotifications {
                                break outer
                            }
                        }
                    }
                } else {
                    var comps = DateComponents()
                    comps.hour = item.hour
                    comps.minute = item.minute
                    let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
                    let request = UNNotificationRequest(
                        identifier: "habit.\(item.id).daily",
                        content: content,
                        trigger: trigger
                    )
                    requests.append(request)
                    if requests.count >= self.maxPendingNotifications {
                        break outer
                    }
                }
            }

            if requests.isEmpty {
                DispatchQueue.main.async {
                    completion(true, true, 0)
                }
                return
            }

            let group = DispatchGroup()
            var scheduledCount = 0
            var hadError = false
            let lock = NSLock()

            for request in requests {
                group.enter()
                self.center.add(request) { addError in
                    lock.lock()
                    if addError == nil {
                        scheduledCount += 1
                    } else {
                        hadError = true
                    }
                    lock.unlock()
                    group.leave()
                }
            }

            group.notify(queue: .main) {
                completion(!hadError || scheduledCount > 0, true, scheduledCount)
            }
        }
    }
}
