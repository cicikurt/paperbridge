package com.paperbridge.pb038;

import android.graphics.Bitmap;
import android.graphics.Point;
import android.graphics.Rect;
import android.graphics.pdf.PdfRenderer;
import android.graphics.pdf.content.PdfPageTextContent;
import android.graphics.pdf.models.FormEditRecord;
import android.graphics.pdf.models.FormWidgetInfo;
import android.graphics.pdf.models.ListItem;
import android.os.ParcelFileDescriptor;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.List;

import static android.os.ParcelFileDescriptor.MODE_CREATE;
import static android.os.ParcelFileDescriptor.MODE_READ_ONLY;
import static android.os.ParcelFileDescriptor.MODE_TRUNCATE;
import static android.os.ParcelFileDescriptor.MODE_WRITE_ONLY;

public final class FrameworkProbe extends Probe {
    @Override JSONObject inspect(File input) throws Exception {
        try (ParcelFileDescriptor descriptor = ParcelFileDescriptor.open(input, MODE_READ_ONLY);
             PdfRenderer renderer = new PdfRenderer(descriptor)) {
            checkPageCount(renderer.getPageCount());
            JSONArray pages = new JSONArray();
            int count = 0;
            for (int index = 0; index < renderer.getPageCount(); index++) {
                try (PdfRenderer.Page page = renderer.openPage(index)) {
                    JSONArray text = new JSONArray();
                    for (PdfPageTextContent content : page.getTextContents()) {
                        text.put(new JSONObject().put("value", content.getText())
                            .put("bounds", content.getBounds().toString()));
                    }
                    JSONArray widgets = new JSONArray();
                    List<FormWidgetInfo> visible = page.getFormWidgetInfos();
                    count += visible.size();
                    checkWidgetCount(count);
                    for (FormWidgetInfo widget : visible) {
                        JSONArray options = new JSONArray();
                        for (ListItem item : widget.getListItems()) {
                            options.put(new JSONObject().put("label", item.getLabel()).put("selected", item.isSelected()));
                        }
                        widgets.put(new JSONObject().put("index", widget.getWidgetIndex())
                            .put("label", widget.getAccessibilityLabel()).put("type", widget.getWidgetType())
                            .put("value", widget.getTextValue()).put("readOnly", widget.isReadOnly())
                            .put("multiline", widget.isMultiLineText()).put("maxLength", widget.getMaxLength())
                            .put("rect", widget.getWidgetRect().toShortString()).put("options", options));
                    }
                    Bitmap bitmap = Bitmap.createBitmap(180, 240, Bitmap.Config.ARGB_8888);
                    bitmap.eraseColor(0xffffffff);
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    pages.put(new JSONObject().put("page", index + 1).put("width", page.getWidth())
                        .put("height", page.getHeight()).put("text", text).put("widgets", widgets)
                        .put("images", page.getImageContents().size()).put("ink", ink(bitmap)));
                }
            }
            return new JSONObject().put("formType", renderer.getPdfFormType()).put("pages", pages);
        }
    }

    @Override JSONObject edit(File input, File output, String field, String value) throws Exception {
        try (ParcelFileDescriptor descriptor = ParcelFileDescriptor.open(input, MODE_READ_ONLY);
             PdfRenderer renderer = new PdfRenderer(descriptor)) {
            int invalidatedRegions;
            try (PdfRenderer.Page page = renderer.openPage(0)) {
                // This fixture has /T field names but the probe reads empty accessibility labels.
                // Indices here come from the known fixture layout and are never applied to arbitrary files.
                int widgetIndex = switch (field) {
                    case "Full name" -> 0;
                    case "Student code" -> 2;
                    case "Notes" -> 3;
                    case "Program" -> 5;
                    case "Consent" -> 6;
                    case "Attendance" -> 8; // Second radio widget is Campus.
                    default -> throw new IllegalArgumentException("unknown synthetic field: " + field);
                };
                FormWidgetInfo widget = page.getFormWidgetInfoAtIndex(widgetIndex);
                FormEditRecord.Builder change = switch (widget.getWidgetType()) {
                    case FormWidgetInfo.WIDGET_TYPE_TEXTFIELD -> new FormEditRecord.Builder(
                        FormEditRecord.EDIT_TYPE_SET_TEXT, 0, widget.getWidgetIndex()).setText(value);
                    case FormWidgetInfo.WIDGET_TYPE_COMBOBOX -> {
                        List<ListItem> items = widget.getListItems();
                        int index = 0;
                        while (index < items.size() && !"Engineering".equals(items.get(index).getLabel())) index++;
                        if (index == items.size()) throw new IllegalArgumentException("sample choice missing");
                        yield new FormEditRecord.Builder(FormEditRecord.EDIT_TYPE_SET_INDICES, 0,
                            widget.getWidgetIndex()).setSelectedIndices(new int[]{index});
                    }
                    case FormWidgetInfo.WIDGET_TYPE_CHECKBOX, FormWidgetInfo.WIDGET_TYPE_RADIOBUTTON -> {
                        Rect area = widget.getWidgetRect();
                        yield new FormEditRecord.Builder(FormEditRecord.EDIT_TYPE_CLICK, 0, widget.getWidgetIndex())
                            .setClickPoint(new Point(area.centerX(), area.centerY()));
                    }
                    default -> throw new IllegalArgumentException("unsupported probe widget type");
                };
                invalidatedRegions = page.applyEdit(change.build()).size();
            }
            try (ParcelFileDescriptor target = ParcelFileDescriptor.open(output, MODE_WRITE_ONLY | MODE_CREATE | MODE_TRUNCATE)) {
                renderer.write(target, false);
            }
            return new JSONObject().put("invalidatedRegions", invalidatedRegions);
        }
    }

}
