package com.zyx.academy;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.os.SystemClock;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class NativeBridgeOriginTest {
    private static final String OFFLINE = "https://localhost/index.html?zyx-recovery=1";
    private static final String PATH = "/__android_bridge_contract";
    private static final String STABLE = "https://www.zyxacademy.com";
    // Also bridge-allowed for the stable flavor ahead of the LMS cutover.
    private static final String STABLE_APP = "https://app.zyxacademy.com";
    private static final String NIGHTLY = "https://app-staging.zyxacademy.com";
    private static final String ONLINE_HTML =
        "<!doctype html><body data-result='missing'>"
        + "<script>"
        + "const c=window.Capacitor;"
        + "if(c?.getPlatform?.()==='android' && typeof c?.Plugins?.ZyxGoogleAuth?.signIn==='function') {"
        + " document.body.dataset.result='calling';"
        + " c.Plugins.ZyxAppUpdater.getAppCapabilities().then("
        + "  r=>document.body.dataset.result=typeof r.fcmConfigured==='boolean'?'native':'bad-result',"
        + "  ()=>document.body.dataset.result='rejected');"
        + "}"
        + "</script>";
    private static final String UNTRUSTED_HTML =
        "<!doctype html><body data-result='pending'><script>"
        + "document.body.dataset.result=!window.Capacitor&&typeof window.androidBridge==='undefined'?'no-bridge':'bridge-exposed';"
        + "</script>";

    @Test
    public void localAndOnlineDocumentsShareOnlyTheirChannelBridge() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            AtomicReference<String> origin = new AtomicReference<>();
            scenario.onActivity(activity -> {
                boolean nightly = activity.getPackageName().endsWith(".nightly");
                origin.set(nightly ? NIGHTLY : STABLE);
                var bridge = activity.getBridge();
                bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        String url = request.getUrl().toString();
                        if (url.endsWith(PATH)) {
                            String html = url.equals(origin.get() + PATH) ? ONLINE_HTML : UNTRUSTED_HTML;
                            return new WebResourceResponse("text/html", "UTF-8", 200, "OK",
                                Collections.emptyMap(), new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                        }
                        if ("localhost".equals(request.getUrl().getHost())) {
                            return super.shouldInterceptRequest(view, request);
                        }
                        // Keep this test hermetic, including any startup reachability probes.
                        return new WebResourceResponse("text/plain", "UTF-8", 503, "Offline",
                            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                    }
                });
            });

            assertLocalBridge(scenario);
            String online = origin.get() + PATH;
            navigate(scenario, online);
            assertDocument(scenario, online, "document.body?.dataset.result", "native");
            assertLocalBridge(scenario);
            navigate(scenario, online);
            assertDocument(scenario, online, "document.body?.dataset.result", "native");

            String other = origin.get().equals(NIGHTLY) ? STABLE : NIGHTLY;
            // The nightly bridge must also reject the production app host;
            // the stable bridge accepts STABLE_APP by design, so it is only
            // asserted as foreign from the nightly flavor.
            java.util.List<String> foreign = new java.util.ArrayList<>(
                java.util.List.of(other, "https://accounts.google.com", origin.get() + ":8443"));
            if (origin.get().equals(NIGHTLY)) foreign.add(STABLE_APP);
            for (String url : foreign) {
                navigate(scenario, url + PATH);
                assertDocument(scenario, url + PATH, "document.body?.dataset.result", "no-bridge");
            }
        }
    }

    private static void assertLocalBridge(ActivityScenario<MainActivity> scenario) throws Exception {
        navigate(scenario, OFFLINE);
        assertDocument(scenario, OFFLINE,
            "window.Capacitor?.getPlatform?.()==='android' && typeof window.Capacitor?.Plugins?.ZyxOfflineStore?.getLibrarySnapshot==='function'?'local':'missing'",
            "local");
    }

    private static void navigate(ActivityScenario<MainActivity> scenario, String url) {
        scenario.onActivity(activity -> activity.getBridge().getWebView().loadUrl(url));
    }

    private static void assertDocument(ActivityScenario<MainActivity> scenario, String url, String expression, String expected)
        throws InterruptedException {
        long deadline = SystemClock.elapsedRealtime() + 15_000;
        String last = null;
        do {
            AtomicReference<String> value = new AtomicReference<>();
            CountDownLatch evaluated = new CountDownLatch(1);
            scenario.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(
                "location.href===" + org.json.JSONObject.quote(url) + " && document.readyState==='complete' ? (" + expression + ") : null",
                result -> { value.set(result); evaluated.countDown(); }));
            assertTrue("WebView did not answer at " + url, evaluated.await(3, TimeUnit.SECONDS));
            last = value.get();
            if (org.json.JSONObject.quote(expected).equals(last)) return;
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < deadline);
        assertEquals(url, org.json.JSONObject.quote(expected), last);
    }
}
