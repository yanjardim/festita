import * as React from "react";
import { Dimensions, Platform, StyleSheet, View } from "react-native";
import {
  KeyboardAvoidingView,
  KeyboardAwareScrollView,
  KeyboardController,
  type KeyboardAvoidingViewProps,
  type KeyboardAwareScrollViewProps,
  type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";

/**
 * Festita keyboard primitives — every screen/sheet with a TextInput should use one of these.
 *
 * - `KeyboardFormScrollView`: scrollable forms. Scrolls the focused input above the keyboard
 *   (frame-synced with the keyboard animation) and lets taps through while the keyboard is open.
 * - `KeyboardSheetAvoider`: full-height container for Modals / bottom sheets. Pads its bottom by
 *   the keyboard height so bottom-anchored sheets and footers ride up with the keyboard.
 * - `useKeyboardReveal`: for inline autocomplete dropdowns rendered *below* an input inside a
 *   `KeyboardFormScrollView` — scrolls the whole field + results into the visible area.
 */

/** Gap kept between the focused caret and the top of the keyboard. */
export const KEYBOARD_BOTTOM_OFFSET = 24;
const REVEAL_MARGIN = 12;

/** Host-view instance (what a `ref` on `<View>` resolves to). */
export type ViewRef = React.ComponentRef<typeof View>;

type RevealFn = (target: ViewRef | null) => void;

const KeyboardRevealContext = React.createContext<RevealFn | null>(null);

/**
 * Returns a function that scrolls the nearest `KeyboardFormScrollView` so `target` is fully
 * visible above the keyboard. No-op outside a `KeyboardFormScrollView`.
 */
export function useKeyboardReveal(): RevealFn {
  const reveal = React.useContext(KeyboardRevealContext);
  return reveal ?? noop;
}

function noop() {}

function measureInWindow(node: ViewRef): Promise<{ y: number; height: number }> {
  return new Promise((resolve) => {
    node.measureInWindow((_x, y, _w, height) => resolve({ y, height }));
  });
}

export type KeyboardFormScrollViewProps = KeyboardAwareScrollViewProps;

export const KeyboardFormScrollView = React.forwardRef<
  KeyboardAwareScrollViewRef,
  React.PropsWithChildren<KeyboardFormScrollViewProps>
>(function KeyboardFormScrollView(
  {
    children,
    bottomOffset = KEYBOARD_BOTTOM_OFFSET,
    keyboardShouldPersistTaps = "handled",
    keyboardDismissMode = Platform.OS === "ios" ? "interactive" : "on-drag",
    ...rest
  },
  forwardedRef,
) {
  const scrollRef = React.useRef<KeyboardAwareScrollViewRef | null>(null);

  const setRef = React.useCallback(
    (node: KeyboardAwareScrollViewRef | null) => {
      scrollRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef],
  );

  const reveal = React.useCallback<RevealFn>((target) => {
    const scroll = scrollRef.current;
    if (!scroll || !target) return;
    const inner = scroll.getInnerViewRef?.() as ViewRef | null | undefined;
    if (!inner) return;

    // Wait one frame so freshly rendered results are laid out before measuring.
    requestAnimationFrame(async () => {
      try {
        const [viewport, content, field] = await Promise.all([
          measureInWindow(scroll as unknown as ViewRef),
          measureInWindow(inner),
          measureInWindow(target),
        ]);
        const keyboardHeight = KeyboardController.isVisible()
          ? (KeyboardController.state()?.height ?? 0)
          : 0;
        const keyboardTop = Dimensions.get("screen").height - keyboardHeight;
        const visibleTop = viewport.y + REVEAL_MARGIN;
        const visibleBottom = Math.min(viewport.y + viewport.height, keyboardTop) - REVEAL_MARGIN;
        const fieldBottom = field.y + field.height;
        if (fieldBottom <= visibleBottom) return;

        // Scroll just enough to show the bottom, but never push the field's top out of view.
        const delta = Math.min(fieldBottom - visibleBottom, field.y - visibleTop);
        if (delta <= 0) return;
        const currentOffset = viewport.y - content.y;
        scroll.scrollTo({ y: currentOffset + delta, animated: true });
      } catch {
        // measuring can fail if the view unmounted mid-frame — nothing to reveal then
      }
    });
  }, []);

  return (
    <KeyboardRevealContext.Provider value={reveal}>
      <KeyboardAwareScrollView
        ref={setRef}
        bottomOffset={bottomOffset}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode={keyboardDismissMode}
        {...rest}
      >
        {children}
      </KeyboardAwareScrollView>
    </KeyboardRevealContext.Provider>
  );
});

export type KeyboardSheetAvoiderProps = Omit<KeyboardAvoidingViewProps, "behavior">;

/**
 * Fills its parent and lifts bottom-anchored content (sheets, sticky footers) above the keyboard.
 * Uses `automaticOffset` so it works inside iOS page-sheet modals and below headers without
 * hand-tuned `keyboardVerticalOffset` values.
 */
export function KeyboardSheetAvoider({ style, ...props }: KeyboardSheetAvoiderProps) {
  return (
    <KeyboardAvoidingView
      behavior="padding"
      automaticOffset
      style={[styles.fill, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
