import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { describe, expect, it } from "vitest";
import { DropdownMenu } from "../src/components/ui/dropdown-menu";

// A modal Radix menu turns on react-remove-scroll, which hides the page scrollbar and adds
// `margin-right: <scrollbar width>` to <body>. That shrinks the full-width sticky header and leaves
// a strip at the right edge while any menu is open, so our menus have to be non-modal by default.
describe("DropdownMenu", () => {
  const render = (props: React.ComponentProps<typeof DropdownMenu>) =>
    (DropdownMenu as unknown as (p: typeof props) => React.ReactElement<{ modal?: boolean }>)(props);

  it("is non-modal by default so opening it does not lock page scroll", () => {
    const element = render({ children: null });
    expect(element.type).toBe(DropdownMenuPrimitive.Root);
    expect(element.props.modal).toBe(false);
  });

  it("still lets a caller opt into modal behaviour", () => {
    expect(render({ children: null, modal: true }).props.modal).toBe(true);
  });
});
