package com.paperbridge.pb038;

import android.app.Activity;
import android.app.Instrumentation;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.os.ext.SdkExtensions;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.PrintWriter;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.Arrays;

abstract class Probe extends Instrumentation {
    static final long MAX_BYTES = 8L * 1024 * 1024;
    static final int MAX_PAGES = 50;
    static final int MAX_WIDGETS = 100;

    abstract JSONObject inspect(File input) throws Exception;
    abstract JSONObject edit(File input, File output, String field, String value) throws Exception;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        File directory = getTargetContext().getFilesDir();
        try (PrintWriter report = new PrintWriter(new File(directory, "results.jsonl"), "UTF-8")) {
            int sdk = Build.VERSION.SDK_INT;
            report.println(new JSONObject().put("sdk", sdk).put("model", Build.MODEL)
                .put("build", Build.FINGERPRINT).put("abi", String.join(",", Build.SUPPORTED_ABIS))
                .put("extensions", sdk >= 30 ? SdkExtensions.getAllExtensionVersions().toString() : "none"));
            String[] assets = getTargetContext().getAssets().list("samples");
            if (assets == null || assets.length == 0) throw new IllegalStateException("No synthetic fixtures in APK");
            Arrays.sort(assets);
            for (String asset : assets) {
                File input = new File(directory, "input.pdf");
                try (InputStream source = getTargetContext().getAssets().open("samples/" + asset);
                     FileOutputStream target = new FileOutputStream(input)) {
                    source.transferTo(target);
                }
                String original = sha256(input);
                record(report, asset, "inspect", () -> {
                    if (input.length() > MAX_BYTES) throw new IllegalArgumentException("probe size limit");
                    return inspect(input).put("inputSha256", original).put("bytes", input.length());
                });
                if (asset.equals("P03-ordinary.pdf")) {
                    edit(report, asset, input, directory, "name", "Full name", "Avery After", original);
                    edit(report, asset, input, directory, "code", "Student code", "00073", original);
                }
                if (asset.equals("P04-controls.pdf")) {
                    edit(report, asset, input, directory, "multiline", "Notes", "First line\nSecond line", original);
                    edit(report, asset, input, directory, "dropdown", "Program", "ENG", original);
                    edit(report, asset, input, directory, "checkbox", "Consent", "Yes", original);
                    edit(report, asset, input, directory, "radio", "Attendance", "Campus", original);
                    edit(report, asset, input, directory, "repeated", "Student code", "00073", original);
                    edit(report, asset, input, directory, "long", "Full name", "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789", original);
                    edit(report, asset, input, directory, "glyph", "Full name", "Avery 漢 ☃", original);
                }
            }
            if (report.checkError()) throw new IllegalStateException("Unable to save report");
            result.putString("stream", "\nPB-038 probe completed. Read files/results.jsonl for case observations.\n");
            finish(Activity.RESULT_OK, result);
        } catch (Exception error) {
            result.putString("stream", "\n" + error + "\n");
            finish(Activity.RESULT_CANCELED, result);
        }
    }

    static void checkPageCount(int count) {
        if (count < 1 || count > MAX_PAGES) throw new IllegalArgumentException("probe page limit: " + count);
    }

    static void checkWidgetCount(int count) {
        if (count > MAX_WIDGETS) throw new IllegalArgumentException("probe widget limit: " + count);
    }

    static int ink(Bitmap bitmap) {
        try {
            int dark = 0;
            for (int y = 0; y < bitmap.getHeight(); y += 2) {
                for (int x = 0; x < bitmap.getWidth(); x += 2) {
                    int pixel = bitmap.getPixel(x, y);
                    if ((pixel >>> 24) != 0 && (pixel & 0xff) < 200) dark++;
                }
            }
            return dark;
        } finally {
            bitmap.recycle();
        }
    }

    static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream stream = Files.newInputStream(file.toPath())) {
            byte[] buffer = new byte[8192];
            for (int size; (size = stream.read(buffer)) != -1;) digest.update(buffer, 0, size);
        }
        StringBuilder hex = new StringBuilder();
        for (byte value : digest.digest()) hex.append(String.format("%02x", value & 0xff));
        return hex.toString();
    }

    private void edit(PrintWriter report, String sample, File input, File directory,
                      String name, String field, String value, String original) throws Exception {
        File output = new File(directory, name + ".pdf");
        Files.deleteIfExists(output.toPath());
        record(report, sample, name, () -> {
            JSONObject changes = edit(input, output, field, value);
            return changes.put("requested", value).put("pdf", output.getName())
                .put("outputSha256", sha256(output)).put("sourceUnchanged", original.equals(sha256(input)))
                .put("reopened", inspect(output));
        });
    }

    private static void record(PrintWriter report, String file, String step, Observation task) throws Exception {
        long start = SystemClock.elapsedRealtime();
        JSONObject row = new JSONObject().put("file", file).put("step", step);
        try {
            row.put("result", task.run());
        } catch (Exception | LinkageError error) {
            row.put("error", error.getClass().getSimpleName() + ": " + error.getMessage());
        }
        Runtime runtime = Runtime.getRuntime();
        row.put("ms", SystemClock.elapsedRealtime() - start);
        row.put("javaHeapKiB", (runtime.totalMemory() - runtime.freeMemory()) / 1024);
        report.println(row);
        report.flush();
    }

    private interface Observation { JSONObject run() throws Exception; }
}
