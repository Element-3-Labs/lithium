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

static void finish(void) {
    if (engine.isRunning) [engine stop];
    [engine.inputNode removeTapOnBus:0];
    engine = nil;
    request = nil;
    task = nil;
}

// Starts listening in `language` (e.g. "fr-CH"); false when it can't (no permission, no microphone).
bool lithium_voice_start(const char *language, lithium_heard heard) {
    if (task != nil) {
        [task cancel];
        finish();
    }
    NSLocale *locale = [NSLocale localeWithLocaleIdentifier:[NSString stringWithUTF8String:language]];
    recognizer = [[SFSpeechRecognizer alloc] initWithLocale:locale] ?: [SFSpeechRecognizer new];
    if (recognizer == nil || !recognizer.isAvailable) return false;
    request = [SFSpeechAudioBufferRecognitionRequest new];
    request.shouldReportPartialResults = YES;
    if (recognizer.supportsOnDeviceRecognition) request.requiresOnDeviceRecognition = YES;
    engine = [AVAudioEngine new];
    AVAudioInputNode *input = engine.inputNode;
    // Voice processing, as for calls: the sound the Mac plays (the music) is cancelled from what
    // the microphone hears, and other audio steps back. Without it (some devices), plain input.
    [input setVoiceProcessingEnabled:YES error:nil];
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
    task = [recognizer recognitionTaskWithRequest:request
                                    resultHandler:^(SFSpeechRecognitionResult *result, NSError *failed) {
                                      if (result != nil) heard(result.bestTranscription.formattedString.UTF8String, result.isFinal, NULL);
                                      else if (failed != nil) heard("", true, failed.localizedDescription.UTF8String);
                                    }];
    return true;
}

// Stops listening: the last words come as final.
void lithium_voice_stop(void) {
    if (engine.isRunning) [engine stop];
    [engine.inputNode removeTapOnBus:0];
    [request endAudio];
}

// Stops without words.
void lithium_voice_cancel(void) {
    [task cancel];
    finish();
}
