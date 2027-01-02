package android.view.accessibility;

import android.graphics.Rect;
import android.os.Bundle;

import java.util.Collections;
import java.util.List;

public class AccessibilityNodeInfo {

    public static final String EXTRA_DATA_TEXT_CHARACTER_LOCATION_KEY =
            "android.view.accessibility.extra.DATA_TEXT_CHARACTER_LOCATION_KEY";
    public static final String EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX =
            "android.view.accessibility.extra.DATA_TEXT_CHARACTER_LOCATION_ARG_START_INDEX";
    public static final String EXTRA_DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH =
            "android.view.accessibility.extra.DATA_TEXT_CHARACTER_LOCATION_ARG_LENGTH";

    public AccessibilityNodeInfo() {}

    public CharSequence getPackageName() { return null; }

    public int getWindowId() { return -1; }

    public void getBoundsInScreen(Rect outBounds) {}

    public CharSequence getClassName() { return null; }

    public String getViewIdResourceName() { return null; }

    public CharSequence getText() { return null; }

    public boolean isShowingHintText() { return false; }

    public CharSequence getHintText() { return null; }

    public boolean isPassword() { return false; }

    public boolean isEditable() { return false; }

    public boolean refreshWithExtraData(String key, Bundle args) { return false; }

    public int getInputType() { return 0; }

    public CharSequence getContentDescription() { return null; }

    public boolean isClickable() { return false; }

    public boolean isFocusable() { return false; }

    public boolean isCheckable() { return false; }

    public boolean isScrollable() { return false; }

    public boolean isLongClickable() { return false; }

    public boolean isFocused() { return false; }

    public boolean isEnabled() { return true; }

    public boolean isChecked() { return false; }

    public boolean isSelected() { return false; }

    public boolean isVisibleToUser() { return false; }

    public List<AccessibilityAction> getActionList() { return Collections.emptyList(); }

    public int getDrawingOrder() { return 0; }

    public RangeInfo getRangeInfo() { return null; }

    public Bundle getExtras() { return null; }

    public CollectionInfo getCollectionInfo() { return null; }

    public CollectionItemInfo getCollectionItemInfo() { return null; }

    public int getChildCount() { return 0; }

    public AccessibilityNodeInfo getChild(int index) { return null; }

    public void recycle() {}

    public static final class AccessibilityAction {
        private final int id;

        public AccessibilityAction(int id, CharSequence label) {
            this.id = id;
        }

        public int getId() { return id; }
    }

    public static final class CollectionInfo {
        public int getRowCount() { return -1; }
    }

    public static final class CollectionItemInfo {
        public int getRowIndex() { return -1; }
    }

    public static final class RangeInfo {
        public float getCurrent() { return 0f; }
        public float getMin() { return 0f; }
        public float getMax() { return 0f; }
    }
}
