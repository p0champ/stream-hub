package app.yggdrasil.tv;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

/**
 * Yggdrasil for Google TV: the Yggdrasil web app in TV mode, plus a bridge that opens titles in the
 * streaming services' own TV apps. The web app is loaded live, so improvements arrive without reinstalling.
 */
public class MainActivity extends Activity {

    private static final String HOME = "https://yggdrasil-gray.vercel.app/?tv=1";
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#070B14"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true); // Halls, Heimdall's Watch, ratings
        s.setMediaPlaybackRequiresUserGesture(false); // trailers
        s.setUserAgentString(s.getUserAgentString() + " YggdrasilTV/1.0");

        web.addJavascriptInterface(new Bridge(), "YggdrasilTV");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Stay inside Yggdrasil; anything else (a trailer, a service link) goes to the right app.
                Uri uri = request.getUrl();
                if ("yggdrasil-gray.vercel.app".equals(uri.getHost())) return false;
                openExternal(uri.toString(), null);
                return true;
            }
        });

        setContentView(web);
        web.requestFocus(View.FOCUS_DOWN);
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(HOME);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    /** Back on the remote: let the web app close dialogs or go back first; leave the app only from Home. */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) {
                web.evaluateJavascript("(window.__yggBack && window.__yggBack()) ? 'yes' : 'no'", result -> {
                    if (!"\"yes\"".equals(result)) finish();
                });
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    /** Called from the web app's Bifrost button. */
    private class Bridge {
        @JavascriptInterface
        public void open(String json) {
            try {
                JSONObject o = new JSONObject(json);
                final String url = o.getString("url");
                final String service = o.optString("service", "");
                runOnUiThread(() -> openExternal(url, service));
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Couldn’t open that title", Toast.LENGTH_SHORT).show());
            }
        }
    }

    private static String tvPackage(String service) {
        switch (service) {
            case "netflix": return "com.netflix.ninja";
            case "prime": return "com.amazon.amazonvideo.livingroom";
            case "disney": return "com.disney.disneyplus";
            case "hbomax": return "com.wbd.stream";
            case "appletv": return "com.apple.atve.androidtv.appletv";
            default: return null;
        }
    }

    private static String serviceFor(String url) {
        if (url.contains("netflix.com")) return "netflix";
        if (url.contains("primevideo.com")) return "prime";
        if (url.contains("disneyplus.com")) return "disney";
        if (url.contains("hbomax.com")) return "hbomax";
        if (url.contains("tv.apple.com")) return "appletv";
        return null;
    }

    /** Prime's TV app expects app.primevideo.com/detail?gti=…; the web app uses www.primevideo.com/detail/<gti>. */
    private static String forTv(String service, String url) {
        if ("prime".equals(service)) {
            Uri u = Uri.parse(url);
            String path = u.getPath() == null ? "" : u.getPath();
            if (path.startsWith("/detail/amzn1.dv.gti")) {
                String gti = path.substring("/detail/".length()).replace("/", "");
                return "https://app.primevideo.com/detail?gti=" + gti + "&action=play";
            }
        }
        return url;
    }

    private void openExternal(String url, String service) {
        if (service == null || service.isEmpty()) service = serviceFor(url);
        String pkg = service == null ? null : tvPackage(service);
        String target = service == null ? url : forTv(service, url);

        if (pkg != null) {
            // Netflix's TV app needs its launcher activity and source=30 to open a title instead of its home screen.
            if ("netflix".equals(service)) {
                Intent n = new Intent(Intent.ACTION_VIEW, Uri.parse(target.replace("https://", "http://")));
                n.setClassName(pkg, "com.netflix.ninja.MainActivity");
                n.putExtra("source", "30");
                n.addFlags(0x10808000);
                if (tryStart(n)) return;
            }
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(target));
            i.setPackage(pkg);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            if (tryStart(i)) return;

            // The app doesn't take this link (for example a search): open the app itself.
            Intent launch = getPackageManager().getLeanbackLaunchIntentForPackage(pkg);
            if (launch == null) launch = getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch != null && tryStart(launch)) {
                Toast.makeText(this, "Search for the title in the app", Toast.LENGTH_LONG).show();
                return;
            }
            Toast.makeText(this, "That streaming app isn’t installed on this TV", Toast.LENGTH_LONG).show();
            return;
        }
        Intent any = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        if (!tryStart(any)) Toast.makeText(this, "No app on this TV can open that", Toast.LENGTH_SHORT).show();
    }

    private boolean tryStart(Intent i) {
        try {
            startActivity(i);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }
}
