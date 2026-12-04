// Now Playing on the Mac: the media keys, headphones and Control Center's player drive Lithium.
// macOS gives them to the app that last said it plays (MPNowPlayingInfoCenter): Lithium says so
// each time it plays, so it takes them back from another app that played before it.
#import <Foundation/Foundation.h>
#import <MediaPlayer/MediaPlayer.h>

// A control pressed: `command` (play, pause, toggle, next, previous, stop, seek) and, for seek, where.
typedef void (*lithium_media_key)(const char *command, double position);

void lithium_media_install(lithium_media_key key) {
    MPRemoteCommandCenter *center = MPRemoteCommandCenter.sharedCommandCenter;
    NSDictionary<NSString *, MPRemoteCommand *> *commands = @{
        @"play" : center.playCommand,
        @"pause" : center.pauseCommand,
        @"toggle" : center.togglePlayPauseCommand,
        @"next" : center.nextTrackCommand,
        @"previous" : center.previousTrackCommand,
        @"stop" : center.stopCommand,
    };
    [commands enumerateKeysAndObjectsUsingBlock:^(NSString *name, MPRemoteCommand *command, BOOL *stop) {
      const char *named = name.UTF8String;
      command.enabled = YES;
      [command addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
        key(named, 0);
        return MPRemoteCommandHandlerStatusSuccess;
      }];
    }];
    center.changePlaybackPositionCommand.enabled = YES;
    [center.changePlaybackPositionCommand addTargetWithHandler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
      key("seek", ((MPChangePlaybackPositionCommandEvent *)event).positionTime);
      return MPRemoteCommandHandlerStatusSuccess;
    }];
}

// What plays (`state`: 0 nothing, 1 playing, 2 paused); `duration` 0 when unknown.
void lithium_media_update(const char *title, const char *artist, double duration, double position, int state, bool next, bool previous) {
    NSString *named = [NSString stringWithUTF8String:title];
    NSString *by = [NSString stringWithUTF8String:artist];
    dispatch_async(dispatch_get_main_queue(), ^{
      MPNowPlayingInfoCenter *center = MPNowPlayingInfoCenter.defaultCenter;
      MPRemoteCommandCenter *commands = MPRemoteCommandCenter.sharedCommandCenter;
      if (state == 0) {
          center.nowPlayingInfo = nil;
          center.playbackState = MPNowPlayingPlaybackStateStopped;
          return;
      }
      NSMutableDictionary *info = [@{
          MPMediaItemPropertyTitle : named,
          MPMediaItemPropertyArtist : by,
          MPNowPlayingInfoPropertyElapsedPlaybackTime : @(position),
          MPNowPlayingInfoPropertyPlaybackRate : @(state == 1 ? 1.0 : 0.0),
      } mutableCopy];
      if (duration > 0) info[MPMediaItemPropertyPlaybackDuration] = @(duration);
      center.nowPlayingInfo = info;
      center.playbackState = state == 1 ? MPNowPlayingPlaybackStatePlaying : MPNowPlayingPlaybackStatePaused;
      commands.nextTrackCommand.enabled = next;
      commands.previousTrackCommand.enabled = previous;
    });
}

// ---------- the media keys taken directly (opt-in) ----------
// A session event tap sees the keyboard's media keys before macOS routes them to the Now Playing
// app: while it runs, they all come to Lithium (and no other app gets them). macOS asks once for
// Accessibility to allow it.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

static CFMachPortRef tap = NULL;
static CFRunLoopSourceRef tapSource = NULL;
static lithium_media_key tapKey = NULL;

// NX_KEYTYPE_PLAY, NEXT, PREVIOUS, FAST, REWIND (IOKit's ev_keymap.h).
static const char *commandOf(int key) {
    switch (key) {
    case 16: return "toggle";
    case 17: case 19: return "next";
    case 18: case 20: return "previous";
    default: return NULL;
    }
}

static CGEventRef tapped(CGEventTapProxy proxy, CGEventType type, CGEventRef event, void *context) {
    if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
        if (tap != NULL) CGEventTapEnable(tap, true);
        return event;
    }
    if (type != NX_SYSDEFINED) return event;
    NSEvent *key = [NSEvent eventWithCGEvent:event];
    if (key.subtype != 8) return event;
    int code = (int)((key.data1 & 0xFFFF0000) >> 16);
    bool down = ((key.data1 & 0xFF00) >> 8) == 0xA;
    const char *command = commandOf(code);
    if (command == NULL) return event;
    if (down && !(key.data1 & 0x1) && tapKey != NULL) tapKey(command, -1);
    // Taken: neither the key down nor its key up goes on to another app.
    return NULL;
}

// Starts (or stops) taking the media keys; false when macOS doesn't allow it yet (it asks then).
bool lithium_media_capture(bool on, lithium_media_key key) {
    if (!on) {
        if (tap != NULL) {
            CGEventTapEnable(tap, false);
            CFRunLoopRemoveSource(CFRunLoopGetMain(), tapSource, kCFRunLoopCommonModes);
            CFRelease(tapSource);
            CFRelease(tap);
            tap = NULL;
            tapSource = NULL;
        }
        return true;
    }
    if (tap != NULL) return true;
    NSDictionary *ask = @{(__bridge NSString *)kAXTrustedCheckOptionPrompt : @YES};
    if (!AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)ask)) return false;
    tapKey = key;
    tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, CGEventMaskBit(NX_SYSDEFINED), tapped, NULL);
    if (tap == NULL) return false;
    tapSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0);
    CFRunLoopAddSource(CFRunLoopGetMain(), tapSource, kCFRunLoopCommonModes);
    CGEventTapEnable(tap, true);
    return true;
}
