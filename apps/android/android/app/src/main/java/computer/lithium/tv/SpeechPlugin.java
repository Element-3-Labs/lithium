package computer.lithium.tv;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Speech to text with the device's recognizer (Google's on Android TV and Google TV; none on Fire TV).
 * Posts `heard` events {text, final, error}: partial words while speaking, then the final ones.
 * Also says short replies aloud with the device's text-to-speech (the web view has none).
 */
@CapacitorPlugin(
    name = "Speech",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class SpeechPlugin extends Plugin {
    private SpeechRecognizer recognizer;
    private TextToSpeech tts;
    /** The engine is ready (it starts asynchronously); what to say once it is. */
    private boolean ttsReady;
    private Runnable afterInit;

    @PluginMethod
    public void available(PluginCall call) {
        JSObject result = new JSObject();
        result.put("value", SpeechRecognizer.isRecognitionAvailable(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphoneAnswered");
            return;
        }
        listen(call);
    }

    @PermissionCallback
    private void microphoneAnswered(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) listen(call);
        else call.reject("Lithium isn’t allowed to listen. Allow the microphone for Lithium in the device’s settings.");
    }

    private void listen(PluginCall call) {
        String language = call.getString("language");
        getActivity().runOnUiThread(() -> {
            end();
            recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            recognizer.setRecognitionListener(new Listener());
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            if (language != null && !language.isEmpty()) intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            recognizer.startListening(intent);
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (recognizer != null) recognizer.stopListening();
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            end();
            call.resolve();
        });
    }

    /** Says `text` in `language` (`fr-FR`), replacing what was being said; silent when the device has no voice for it. */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String language = call.getString("language", "en-US");
        call.resolve();
        Runnable say = () -> {
            int found = tts.setLanguage(Locale.forLanguageTag(language));
            if (found != TextToSpeech.LANG_MISSING_DATA && found != TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lithium-reply");
            }
        };
        getActivity().runOnUiThread(() -> {
            if (ttsReady) {
                say.run();
                return;
            }
            // Starting (asynchronously): the latest reply is said once it's ready.
            afterInit = say;
            if (tts != null) return;
            tts = new TextToSpeech(getContext(), (status) -> getActivity().runOnUiThread(() -> {
                ttsReady = status == TextToSpeech.SUCCESS;
                Runnable next = afterInit;
                afterInit = null;
                if (ttsReady && next != null) next.run();
            }));
        });
    }

    @Override
    protected void handleOnDestroy() {
        end();
        if (tts != null) tts.shutdown();
    }

    /** On the UI thread. */
    private void end() {
        if (recognizer == null) return;
        recognizer.cancel();
        recognizer.destroy();
        recognizer = null;
    }

    private void heard(String text, boolean last, String error) {
        JSObject event = new JSObject();
        event.put("text", text);
        event.put("final", last);
        if (error != null) event.put("error", error);
        notifyListeners("heard", event);
    }

    private static String first(Bundle results) {
        ArrayList<String> words = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return words == null || words.isEmpty() ? "" : words.get(0);
    }

    private class Listener implements RecognitionListener {
        @Override public void onPartialResults(Bundle partial) {
            heard(first(partial), false, null);
        }

        @Override public void onResults(Bundle results) {
            heard(first(results), true, null);
            end();
        }

        @Override public void onError(int code) {
            // Nothing (more) heard is not a failure: what was heard before still counts.
            boolean silent = code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
            heard("", true, silent ? null : describe(code));
            end();
        }

        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onEndOfSpeech() {}
        @Override public void onEvent(int eventType, Bundle params) {}
    }

    private static String describe(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "Lithium isn’t allowed to listen. Allow the microphone for Lithium in the device’s settings.";
            case SpeechRecognizer.ERROR_AUDIO: return "No microphone could be used.";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "Speech recognition needs the internet on this device.";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "Speech recognition is busy; try again in a moment.";
            default: return "Speech recognition failed (" + code + ").";
        }
    }
}
