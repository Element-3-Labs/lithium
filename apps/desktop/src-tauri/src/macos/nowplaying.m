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
