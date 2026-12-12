package dev.kitotsu.jkanimecontrol;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.widget.TextView;
import android.widget.Toast;
import com.google.zxing.integration.android.IntentIntegrator;
import com.google.zxing.integration.android.IntentResult;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.security.SecureRandom;

public final class MainActivity extends Activity {
    private RelayServer server;
    private WebView webView;
    private String pairToken;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        pairToken = getPreferences(MODE_PRIVATE).getString("pair_token", null);
        if (pairToken == null) {
            byte[] random = new byte[8];
            new SecureRandom().nextBytes(random);
            StringBuilder builder = new StringBuilder();
            for (byte value : random) builder.append(String.format("%02X", value & 0xff));
            pairToken = builder.toString();
            getPreferences(MODE_PRIVATE).edit().putString("pair_token", pairToken).apply();
        }
        try {
            server = new RelayServer(this, pairToken);
            server.start();
            webView = new WebView(this);
            webView.getSettings().setJavaScriptEnabled(true);
            webView.getSettings().setDomStorageEnabled(true);
            webView.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri url = request.getUrl();
                    if (request.isForMainFrame() && "jkcontrol".equals(url.getScheme()) && "scan".equals(url.getHost())) {
                        new IntentIntegrator(MainActivity.this)
                            .setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
                            .setPrompt("Escanea el QR de la extensión")
                            .setBeepEnabled(false)
                            .setOrientationLocked(false)
                            .initiateScan();
                        return true;
                    }
                    return request.isForMainFrame() && !("http".equals(url.getScheme()) &&
                        "127.0.0.1".equals(url.getHost()) && url.getPort() == 8765);
                }
            });
            setContentView(webView);
            webView.loadUrl("http://127.0.0.1:8765/app");
            if (getIntent() != null && getIntent().getData() != null) sendPairing(getIntent().getData().toString());
        } catch (Exception error) {
            TextView message = new TextView(this);
            message.setPadding(32, 32, 32, 32);
            message.setText("No se pudo iniciar el control local: " + error.getMessage());
            setContentView(message);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.getData() != null) sendPairing(intent.getData().toString());
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        IntentResult result = IntentIntegrator.parseActivityResult(requestCode, resultCode, data);
        if (result != null) {
            if (result.getContents() != null) sendPairing(result.getContents());
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void sendPairing(String raw) {
        Uri qr = Uri.parse(raw);
        if (!qr.isHierarchical() || !"jkcontrol".equals(qr.getScheme()) || !"pair".equals(qr.getHost())) {
            Toast.makeText(this, "Este QR no es de JKAnime Control.", Toast.LENGTH_LONG).show();
            return;
        }
        String desktop = qr.getQueryParameter("desktop");
        String nonce = qr.getQueryParameter("nonce");
        if (desktop == null || !desktop.matches("[0-9.]+:8766") || nonce == null || nonce.length() < 20) {
            Toast.makeText(this, "Este QR no es de JKAnime Control.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            String host = desktop.substring(0, desktop.indexOf(':'));
            InetAddress address = InetAddress.getByName(host);
            if (!(address instanceof Inet4Address) || !address.isSiteLocalAddress() || server == null)
                throw new Exception("Dirección del portátil no válida");
            server.setPairNonce(nonce);
            Toast.makeText(this, "QR leído. Espera a que la extensión detecte el móvil.", Toast.LENGTH_LONG).show();
        } catch (Exception error) {
            Toast.makeText(this, "QR no válido o sin conexión Wi-Fi.", Toast.LENGTH_LONG).show();
        }
    }

    @Override protected void onDestroy() {
        if (webView != null) webView.destroy();
        if (server != null) server.close();
        super.onDestroy();
    }
}
