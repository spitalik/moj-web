package sk.healthcompanion.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import android.util.Base64;

/**
 * Prehľad pre lekára: tlač (systémové okno tlače, aj „Uložiť ako PDF“), zdieľanie a e-mail súboru (PDF z appky).
 * WebView v appke nepodporuje window.print() ani navigator.share so súbormi.
 */
@CapacitorPlugin(name = "HcReport")
public class HcReportPlugin extends Plugin {

    private WebView printView; // drží sa, kým systém pripravuje tlač

    /** Obsah súboru: "b64" (binárne, napr. PDF) alebo text v "textKey" (UTF-8). */
    private static byte[] payload(PluginCall call, String textKey) {
        String b64 = call.getString("b64", null);
        if (b64 != null && b64.length() > 0) return Base64.decode(b64, Base64.DEFAULT);
        return call.getString(textKey, "").getBytes(StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void print(PluginCall call) {
        final String html = call.getString("html", "");
        final String title = call.getString("title", "Spitalik Medication & Visits Tracker");
        getActivity().runOnUiThread(() -> {
            try {
                WebView wv = new WebView(getActivity());
                printView = wv;
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(title);
                        pm.print(title, adapter, new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                        call.resolve();
                    }
                });
                wv.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            } catch (Exception e) {
                call.reject("print failed", e);
            }
        });
    }

    /**
     * E-mail s prílohou: otvorí e-mailovú appku s vyplneným adresátom, predmetom, textom a súborom.
     * Odošle ho používateľ sám. Ak e-mailová appka chýba, ponúkne bežné zdieľanie.
     */
    @PluginMethod
    public void email(PluginCall call) {
        String to = call.getString("to", "");
        String subject = call.getString("subject", "Spitalik Medication & Visits Tracker");
        String body = call.getString("body", "");
        byte[] data = payload(call, "data");
        String mime = call.getString("mime", "text/plain");
        String fileName = call.getString("fileName", "file.txt").replaceAll("[^A-Za-z0-9._-]", "_");
        try {
            File dir = new File(getContext().getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("no cache dir");
            File file = new File(dir, fileName);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            if (to.length() > 0) send.putExtra(Intent.EXTRA_EMAIL, new String[] { to });
            send.putExtra(Intent.EXTRA_SUBJECT, subject);
            send.putExtra(Intent.EXTRA_TEXT, body);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // Len e-mailové appky (tie, ktoré vedia mailto:).
            Intent mail = new Intent(send);
            mail.setSelector(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:")));
            Intent pick = mail.resolveActivity(getContext().getPackageManager()) != null ? mail : send;
            Intent chooser = Intent.createChooser(pick, subject);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("email failed", e);
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        byte[] data = payload(call, "html");
        String mime = call.getString("mime", "text/html");
        String fileName = call.getString("fileName", "report.html").replaceAll("[^A-Za-z0-9._-]", "_");
        String title = call.getString("title", "Spitalik Medication & Visits Tracker");
        try {
            File dir = new File(getContext().getCacheDir(), "share");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("no cache dir");
            File file = new File(dir, fileName);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, title);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, title);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("share failed", e);
        }
    }
}
