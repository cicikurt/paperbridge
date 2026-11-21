package com.paperbridge.pb038;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.security.MessageDigest;

/** System-picker exercise limited to bundled synthetic fixtures. */
public final class PickerActivity extends Activity {
    private static final int OPEN = 1;
    private static final int CREATE = 2;
    private TextView status;
    private Button export;
    private Uri source;
    private byte[] original;
    private File input;
    private File output;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        input = new File(getCacheDir(), "picker-input.pdf");
        output = new File(getCacheDir(), "picker-output.pdf");
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setOnApplyWindowInsetsListener((view, insets) -> {
            var bars = insets.getInsets(WindowInsets.Type.systemBars());
            view.setPadding(bars.left + 24, bars.top + 24, bars.right + 24, bars.bottom + 24);
            return insets;
        });
        setContentView(layout);
        Button open = new Button(this);
        open.setText("Choose synthetic PDF");
        open.setOnClickListener(view -> picker(Intent.ACTION_OPEN_DOCUMENT, OPEN));
        layout.addView(open);
        export = new Button(this);
        export.setText("Approve Avery After and choose a new copy");
        export.setEnabled(false);
        export.setOnClickListener(view -> {
            try {
                requireCurrentSource();
                FrameworkProbe probe = new FrameworkProbe();
                probe.edit(input, output, "Full name", "Avery After");
                var before = probe.inspect(input).getJSONArray("pages").getJSONObject(0).getJSONArray("widgets");
                var after = probe.inspect(output).getJSONArray("pages").getJSONObject(0).getJSONArray("widgets");
                if (before.length() != after.length()) throw new IOException("widget count changed");
                for (int index = 0; index < before.length(); index++) {
                    String expected = index == 0 ? "Avery After" : before.getJSONObject(index).getString("value");
                    if (!expected.equals(after.getJSONObject(index).getString("value"))) {
                        throw new IOException("field readback differs at " + index);
                    }
                }
                picker(Intent.ACTION_CREATE_DOCUMENT, CREATE);
            } catch (Exception error) {
                output.delete();
                status.setText("Copy preparation failed: " + error.getMessage());
            }
        });
        layout.addView(export);
        status = new TextView(this);
        status.setText("PB-038 test files only");
        layout.addView(status);
    }

    private void picker(String action, int request) {
        Intent intent = new Intent(action).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/pdf").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        if (request == CREATE) intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            .putExtra(Intent.EXTRA_TITLE, "P03-ordinary.pdf");
        startActivityForResult(intent, request);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null || data.getData() == null) {
            if (request == CREATE) output.delete();
            status.setText(request == OPEN ? "Selection cancelled" : "Export cancelled");
            return;
        }
        Uri uri = data.getData();
        try {
            if (request == OPEN) inspectSelection(uri);
            if (request == CREATE) deliverCopy(uri);
        } catch (Exception error) {
            status.setText(request == OPEN ? "Choose the original again: " + error.getMessage()
                : "Export failed: " + error.getMessage());
        } finally {
            if (request == CREATE) output.delete();
        }
    }

    private void inspectSelection(Uri uri) throws Exception {
        export.setEnabled(false);
        source = null;
        original = null;
        byte[] data = read(uri);
        if (MessageDigest.isEqual(data, fixture("P03-ordinary.pdf"))) {
            Files.write(input.toPath(), data);
            new FrameworkProbe().inspect(input);
            source = uri;
            original = data;
            export.setEnabled(true);
            status.setText("Original verified. SHA-256 " + Probe.sha256(input));
        } else if (MessageDigest.isEqual(data, fixture("P01-text.pdf"))) {
            Files.write(input.toPath(), data);
            var pages = new FrameworkProbe().inspect(input).getJSONArray("pages");
            status.setText("Page 2: " + pages.getJSONObject(1).getJSONArray("text").getJSONObject(0).getString("value")
                + "\nSHA-256 " + Probe.sha256(input));
        } else {
            throw new IOException("SHA-256 differs from bundled fixture");
        }
    }

    private void deliverCopy(Uri uri) throws Exception {
        requireCurrentSource();
        if (source.equals(uri) || !output.isFile()) throw new IOException("new output location required");
        byte[] expected = Files.readAllBytes(output.toPath());
        try (OutputStream target = getContentResolver().openOutputStream(uri, "wt")) {
            if (target == null) throw new IOException("destination unavailable");
            target.write(expected);
        }
        if (!MessageDigest.isEqual(expected, read(uri))) throw new IOException("readback differs");
        status.setText("Copy reopened. SHA-256 " + Probe.sha256(output));
    }

    private void requireCurrentSource() throws Exception {
        if (source == null || !MessageDigest.isEqual(original, read(source))) {
            throw new IOException("source changed; choose it again");
        }
    }

    private byte[] fixture(String name) throws IOException {
        try (InputStream stream = getAssets().open("samples/" + name)) { return stream.readAllBytes(); }
    }

    private byte[] read(Uri uri) throws IOException {
        try (InputStream stream = getContentResolver().openInputStream(uri)) {
            if (stream == null) throw new IOException("read permission unavailable");
            byte[] data = stream.readNBytes((int) Probe.MAX_BYTES + 1);
            if (data.length > Probe.MAX_BYTES) throw new IOException("probe size limit");
            return data;
        }
    }
}
