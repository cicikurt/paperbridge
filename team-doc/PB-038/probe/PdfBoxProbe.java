package com.paperbridge.pb038;

import com.tom_roush.pdfbox.android.PDFBoxResourceLoader;
import com.tom_roush.pdfbox.cos.COSName;
import com.tom_roush.pdfbox.pdmodel.PDDocument;
import com.tom_roush.pdfbox.pdmodel.PDPage;
import com.tom_roush.pdfbox.pdmodel.common.PDRectangle;
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationWidget;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDAcroForm;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDChoice;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDField;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDRadioButton;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTerminalField;
import com.tom_roush.pdfbox.pdmodel.interactive.form.PDTextField;
import com.tom_roush.pdfbox.rendering.ImageType;
import com.tom_roush.pdfbox.rendering.PDFRenderer;
import com.tom_roush.pdfbox.text.PDFTextStripper;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

public final class PdfBoxProbe extends Probe {
    @Override public void onStart() {
        PDFBoxResourceLoader.init(getTargetContext());
        super.onStart();
    }

    @Override JSONObject inspect(File input) throws Exception {
        try (PDDocument document = PDDocument.load(input)) {
            checkPageCount(document.getNumberOfPages());
            PDAcroForm form = document.getDocumentCatalog().getAcroForm(null);
            JSONArray fields = new JSONArray();
            int count = 0;
            if (form != null) {
                for (PDField field : form.getFieldTree()) {
                    if (!(field instanceof PDTerminalField)) continue;
                    JSONArray widgets = new JSONArray();
                    for (PDAnnotationWidget widget : field.getWidgets()) {
                        checkWidgetCount(++count);
                        PDRectangle rect = widget.getRectangle();
                        PDPage page = widget.getPage();
                        int pageNumber = page == null ? 0 : document.getPages().indexOf(page) + 1;
                        widgets.put(new JSONObject().put("page", pageNumber)
                            .put("hidden", widget.isHidden()).put("noView", widget.isNoView())
                            .put("rect", rect == null ? "" : rect.toString()));
                    }
                    JSONObject row = new JSONObject().put("name", field.getFullyQualifiedName())
                        .put("type", field.getFieldType()).put("value", field.getValueAsString())
                        .put("readOnly", field.isReadOnly()).put("widgets", widgets);
                    if (field instanceof PDChoice choice) {
                        row.put("choices", new JSONArray(choice.getOptionsExportValues()));
                        row.put("labels", new JSONArray(choice.getOptionsDisplayValues()));
                    }
                    if (field instanceof PDRadioButton radio) {
                        row.put("choices", new JSONArray(radio.getExportValues()));
                    }
                    if (field instanceof PDTextField text) {
                        row.put("multiline", text.isMultiline()).put("maxLength", text.getMaxLen());
                    }
                    fields.put(row);
                }
            }
            JSONArray pages = new JSONArray();
            PDFTextStripper stripper = new PDFTextStripper();
            PDFRenderer renderer = new PDFRenderer(document);
            for (int index = 0; index < document.getNumberOfPages(); index++) {
                PDPage page = document.getPage(index);
                PDRectangle crop = page.getCropBox();
                stripper.setStartPage(index + 1);
                stripper.setEndPage(index + 1);
                pages.put(new JSONObject().put("page", index + 1).put("text", stripper.getText(document))
                    .put("rotation", page.getRotation()).put("crop", crop.toString())
                    .put("ink", ink(renderer.renderImage(index, 0.29f, ImageType.RGB))));
            }
            return new JSONObject().put("pages", pages).put("fields", fields)
                .put("encrypted", document.isEncrypted()).put("canFill", document.getCurrentAccessPermission().canFillInForm())
                .put("xfa", form != null && form.hasXFA())
                .put("openAction", document.getDocumentCatalog().getCOSObject().containsKey(COSName.OPEN_ACTION))
                .put("signedFields", document.getSignatureDictionaries().size());
        }
    }

    @Override JSONObject edit(File input, File output, String name, String value) throws Exception {
        try (PDDocument document = PDDocument.load(input)) {
            PDField field = document.getDocumentCatalog().getAcroForm().getField(name);
            if (field == null) throw new IllegalArgumentException("sample field unavailable: " + name);
            field.setValue(value);
            document.save(output);
            return new JSONObject();
        }
    }
}
