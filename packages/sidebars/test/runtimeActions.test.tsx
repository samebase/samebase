// @vitest-environment jsdom

import * as React from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";
import {
  useSidebarRuntimeActions,
  useSidebarRuntimeState,
  type SidebarRuntimeActions,
  type SidebarRuntimeState,
} from "../src/SidebarRuntimeInternal.tsx";
import { SidebarLayoutMemoryProvider } from "../src/SidebarLayoutTesting.tsx";

const { act } = React;

Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: vi.fn(() => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() })),
});

it("keeps the identity of the actions when the pane state changes", () => {
  const seen: { actions: SidebarRuntimeActions; state: SidebarRuntimeState }[] = [];
  function Probe() {
    seen.push({ actions: useSidebarRuntimeActions(), state: useSidebarRuntimeState() });
    return null;
  }
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(
      <SidebarLayoutMemoryProvider
        initialState={{
          leftDesktopOpen: true,
          leftDesktopWidthPx: 256,
          leftMobileWidthPx: 256,
          mobilePane: "main",
          mobileSurface: { kind: "unmerged" },
          rightDesktopOpen: true,
          rightDesktopWidthPx: 256,
          rightMobileWidthPx: 256,
        }}
      >
        <Probe />
      </SidebarLayoutMemoryProvider>,
    );
  });
  const first = seen[seen.length - 1];
  act(() => {
    first?.actions.setMobilePane("left");
  });
  const last = seen[seen.length - 1];
  act(() => {
    root.unmount();
  });

  expect(last?.state.mobilePane).toBe("left");
  expect(last?.actions).toBe(first?.actions);
});
