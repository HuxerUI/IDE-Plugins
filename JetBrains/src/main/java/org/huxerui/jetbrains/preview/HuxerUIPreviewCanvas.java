package org.huxerui.jetbrains.preview;

import com.intellij.ui.JBColor;
import com.intellij.ui.components.JBPanelWithEmptyText;

import javax.swing.Scrollable;
import java.awt.Color;
import java.awt.Dimension;
import java.awt.Graphics;
import java.awt.Graphics2D;
import java.awt.Rectangle;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;

final class HuxerUIPreviewCanvas extends JBPanelWithEmptyText implements Scrollable {
    private BufferedImage frame_;
    private double zoom_;
    private boolean dark_;

    void SetFrame(BufferedImage frame, boolean dark) {
        frame_ = frame;
        dark_ = dark;
        revalidate();
        repaint();
    }

    void SetZoom(double zoom) {
        zoom_ = zoom;
        revalidate();
        repaint();
    }

    @Override
    public Dimension getPreferredSize() {
        if (frame_ == null || zoom_ == 0) {
            return super.getPreferredSize();
        }
        var insets = getInsets();
        return new Dimension((int) Math.ceil(frame_.getWidth() * zoom_) + insets.left + insets.right,
                (int) Math.ceil(frame_.getHeight() * zoom_) + insets.top + insets.bottom);
    }

    @Override
    public Dimension getPreferredScrollableViewportSize() {
        return new Dimension(300, 400);
    }

    @Override
    public boolean getScrollableTracksViewportWidth() {
        return zoom_ == 0 || frame_ == null || getParent() == null || getParent().getWidth() >= getPreferredSize().width;
    }

    @Override
    public boolean getScrollableTracksViewportHeight() {
        return zoom_ == 0 || frame_ == null || getParent() == null || getParent().getHeight() >= getPreferredSize().height;
    }

    @Override
    public int getScrollableUnitIncrement(Rectangle bounds, int orientation, int direction) {
        return 20;
    }

    @Override
    public int getScrollableBlockIncrement(Rectangle bounds, int orientation, int direction) {
        return Math.max(20, (orientation == javax.swing.SwingConstants.VERTICAL ? bounds.height : bounds.width) - 20);
    }

    @Override
    protected void paintComponent(Graphics graphics) {
        super.paintComponent(graphics);
        if (frame_ == null) {
            return;
        }
        var insets = getInsets();
        int available_width = getWidth() - insets.left - insets.right;
        int available_height = getHeight() - insets.top - insets.bottom;
        double scale = zoom_ != 0 ? zoom_ : Math.min(1.0, Math.min((double) available_width / frame_.getWidth(),
                (double) available_height / frame_.getHeight()));
        int width = Math.max(1, (int) (frame_.getWidth() * scale));
        int height = Math.max(1, (int) (frame_.getHeight() * scale));
        int x = insets.left + (available_width - width) / 2;
        int y = insets.top + (available_height - height) / 2;
        var drawing = (Graphics2D) graphics.create();
        try {
            drawing.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            drawing.drawImage(frame_, x, y, width, height, dark_ ? new Color(0x191c20) : Color.WHITE, null);
            drawing.setColor(JBColor.border());
            drawing.drawRect(x - 1, y - 1, width + 1, height + 1);
        } finally {
            drawing.dispose();
        }
    }
}
