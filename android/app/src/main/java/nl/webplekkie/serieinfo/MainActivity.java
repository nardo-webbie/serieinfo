package nl.webplekkie.serieinfo;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.Locale;

/** Toont de tv-weergave van SerieInfo en opent streaming-apps. */
public class MainActivity extends Activity {
    private static final String HOST = "serie.webplekkie.nl";
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString() + " SerieInfoTV");
        web.addJavascriptInterface(new Bridge(), "AndroidTV");
        // Alleen de eigen site laden, zodat andere pagina's niet bij de bridge kunnen
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
        });
        setContentView(web);
        web.requestFocus();
        web.loadUrl("https://" + HOST + "/?tv=1");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.tvBack ? window.tvBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    private static String simplify(String name) {
        return name.toLowerCase(Locale.ROOT).replace("+", "plus").replaceAll("[^a-z0-9]", "");
    }

    /** Zoekt een geinstalleerde tv-app op naam, bijvoorbeeld "Netflix" of "Disney+". */
    private Intent findApp(String service) {
        String wanted = simplify(service);
        if (wanted.isEmpty()) return null;
        PackageManager pm = getPackageManager();
        Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER);
        for (ResolveInfo info : pm.queryIntentActivities(query, 0)) {
            if (getPackageName().equals(info.activityInfo.packageName)) continue;
            String label = simplify(info.loadLabel(pm).toString());
            // "Amazon Prime Video" moet ook de app "Prime Video" vinden
            if (label.length() >= 3 && (label.contains(wanted) || wanted.contains(label))) {
                return pm.getLeanbackLaunchIntentForPackage(info.activityInfo.packageName);
            }
        }
        return null;
    }

    private class Bridge {
        @JavascriptInterface
        public void openService(String service) {
            runOnUiThread(() -> {
                Intent intent = findApp(service);
                if (intent != null) startActivity(intent);
                else Toast.makeText(MainActivity.this,
                        "Geen app gevonden voor " + service, Toast.LENGTH_LONG).show();
            });
        }
    }
}
