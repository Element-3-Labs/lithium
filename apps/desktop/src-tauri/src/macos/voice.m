// Speech to text on the Mac: the microphone through AVAudioEngine into SFSpeechRecognizer, on the
// device when the language allows it. Partial words are reported as they come, then the final ones.
#import <AVFoundation/AVFoundation.h>
#import <Foundation/Foundation.h>
#import <Speech/Speech.h>

// Words heard (partial, then final), or why recognition failed (`error`, then final).
typedef void (*lithium_heard)(const char *text, bool final, const char *error);

static AVAudioEngine *engine = nil;
static SFSpeechAudioBufferRecognitionRequest *request = nil;
static SFSpeechRecognitionTask *task = nil;
static SFSpeechRecognizer *recognizer = nil;

// Asks for speech recognition, then the microphone (once; later calls answer at once).
void lithium_voice_request(void *context, void (*done)(void *, bool)) {
    if (NSBundle.mainBundle.bundleIdentifier == nil) return done(context, false);
    [SFSpeechRecognizer requestAuthorization:^(SFSpeechRecognizerAuthorizationStatus status) {
      if (status != SFSpeechRecognizerAuthorizationStatusAuthorized) return done(context, false);
      [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio
                               completionHandler:^(BOOL granted) {
                                 done(context, granted);
                               }];
    }];
}

// Releases the microphone and the recognition session. A session left alive keeps macOS's
// dictation going, and with it the Mac's other sound turned down: the whole Mac goes silent.
static void finish(void) {
    if (engine.isRunning) [engine stop];
    [engine.inputNode removeTapOnBus:0];
    [task cancel];
    engine = nil;
    request = nil;
    task = nil;
}

// Starts listening in `language` (e.g. "fr-CH"); false when it can't (no permission, no microphone).
// `hints`: words to expect, one per line (commands, names in the libraries).
bool lithium_voice_start(const char *language, const char *hints, lithium_heard heard) {
    if (task != nil) {
        [task cancel];
        finish();
    }
    NSLocale *locale = [NSLocale localeWithLocaleIdentifier:[NSString stringWithUTF8String:language]];
    recognizer = [[SFSpeechRecognizer alloc] initWithLocale:locale] ?: [SFSpeechRecognizer new];
    if (recognizer == nil || !recognizer.isAvailable) return false;
    request = [SFSpeechAudioBufferRecognitionRequest new];
    request.shouldReportPartialResults = YES;
    request.contextualStrings = [[NSString stringWithUTF8String:hints] componentsSeparatedByString:@"\n"];
    request.taskHint = SFSpeechRecognitionTaskHintSearch;
    if (recognizer.supportsOnDeviceRecognition) request.requiresOnDeviceRecognition = YES;
    engine = [AVAudioEngine new];
    AVAudioInputNode *input = engine.inputNode;
    // Not voice processing (as for calls): it made recognition worse. The music steps back instead.
    AVAudioFormat *format = [input outputFormatForBus:0];
    if (format.sampleRate == 0) return false;
    SFSpeechAudioBufferRecognitionRequest *feeding = request;
    [input installTapOnBus:0 bufferSize:1024 format:format block:^(AVAudioPCMBuffer *buffer, AVAudioTime *when) {
      [feeding appendAudioPCMBuffer:buffer];
    }];
    [engine prepare];
    NSError *error = nil;
    if (![engine startAndReturnError:&error]) {
        finish();
        return false;
    }
    __block SFSpeechRecognitionTask *mine = nil;
    mine = [recognizer recognitionTaskWithRequest:request
                                    resultHandler:^(SFSpeechRecognitionResult *result, NSError *failed) {
                                      if (result != nil) heard(result.bestTranscription.formattedString.UTF8String, result.isFinal, NULL);
                                      else if (failed != nil) heard("", true, failed.localizedDescription.UTF8String);
                                      // Done (the final words, or a failure): the session goes at once.
                                      if ((result != nil && result.isFinal) || (result == nil && failed != nil)) {
                                          dispatch_async(dispatch_get_main_queue(), ^{
                                            if (task == mine) finish();
                                          });
                                      }
                                    }];
    task = mine;
    return true;
}

// Stops listening: the last words come as final. Should they never come, the session still goes.
void lithium_voice_stop(void) {
    if (engine.isRunning) [engine stop];
    [engine.inputNode removeTapOnBus:0];
    [request endAudio];
    SFSpeechRecognitionTask *stopping = task;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
      if (task != nil && task == stopping) finish();
    });
}

// Stops without words.
void lithium_voice_cancel(void) {
    [task cancel];
    finish();
}
