package com.hardikjoshi.baymax;

import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Sent by the home-screen widget: open Baymax and start talking straight away. */
    public static final String ACTION_TALK = "com.hardikjoshi.baymax.TALK";

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean talkPending = false;
    private int tries = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView web = getBridge().getWebView();
        // Baymax's voice plays without an extra tap after the widget opens the app.
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        checkTalk(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        checkTalk(intent);
    }

    private void checkTalk(Intent intent) {
        if (intent == null || !ACTION_TALK.equals(intent.getAction())) return;
        intent.setAction(Intent.ACTION_MAIN); // handle each tap once
        talkPending = true;
        tries = 0;
        handler.post(this::deliverTalk);
    }

    /** Asks the page to start talking, retrying until the page has loaded. */
    private void deliverTalk() {
        if (!talkPending) return;
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        if (web == null) {
            retry();
            return;
        }
        web.evaluateJavascript(
            "(function(){return window.baymaxTalk ? (window.baymaxTalk(), 'ok') : 'wait';})()",
            result -> {
                if (result != null && result.contains("ok")) talkPending = false;
                else retry();
            });
    }

    private void retry() {
        if (++tries < 60) handler.postDelayed(this::deliverTalk, 250);
    }
}
