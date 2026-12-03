// System notifications on macOS through UNUserNotificationCenter: the API macOS 26 shows. The
// older NSUserNotification (used by the notification plugin) is dropped there without a word.
// Needs a real app bundle (an identifier): a dev run is started inside one (see `dev-bundle.sh`).
#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>

// Shows every notification as a banner, the app in front included: the web UI already decides
// when one is wanted (its "when Lithium isn't in front" or "always" setting).
@interface LithiumNotifyDelegate : NSObject <UNUserNotificationCenterDelegate>
@end
@implementation LithiumNotifyDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler {
    completionHandler(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList);
}
@end

static UNUserNotificationCenter *center(void) {
    // Outside an app bundle the center throws: no notifications then.
    if (NSBundle.mainBundle.bundleIdentifier == nil) return nil;
    static LithiumNotifyDelegate *delegate = nil;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
      delegate = [LithiumNotifyDelegate new];
      UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
    });
    return UNUserNotificationCenter.currentNotificationCenter;
}

// Asks for the permission (once; later calls answer at once). `done(context, granted)`.
void lithium_notify_request(void *context, void (*done)(void *, bool)) {
    UNUserNotificationCenter *c = center();
    if (c == nil) return done(context, false);
    [c requestAuthorizationWithOptions:(UNAuthorizationOptionAlert | UNAuthorizationOptionSound)
                     completionHandler:^(BOOL granted, NSError *error) {
                       done(context, granted);
                     }];
}

// Shows a notification; `tag` replaces the one shown with the same tag. False outside a bundle.
bool lithium_notify(const char *title, const char *body, const char *tag) {
    UNUserNotificationCenter *c = center();
    if (c == nil) return false;
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = [NSString stringWithUTF8String:title];
    if (body) content.body = [NSString stringWithUTF8String:body];
    NSString *identifier = tag ? [NSString stringWithUTF8String:tag] : NSUUID.UUID.UUIDString;
    [c addNotificationRequest:[UNNotificationRequest requestWithIdentifier:identifier content:content trigger:nil]
        withCompletionHandler:^(NSError *error) {
          if (error) NSLog(@"lithium: notification not shown: %@", error);
        }];
    return true;
}
