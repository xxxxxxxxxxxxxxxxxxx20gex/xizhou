import { useLayoutEffect, useRef } from "react";

// Menus sit above the editor, including when the empty workspace centers it.
export function useComposerMenu() {
  const list = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = list.current!;
    const composer = menu.parentElement!;
    function resize() {
      const top = composer.getBoundingClientRect().top;
      menu.style.setProperty("--composer-menu-room", `${Math.max(96, top - 56)}px`);
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(composer);
    window.addEventListener("resize", resize);
    return () => { observer.disconnect(); window.removeEventListener("resize", resize); };
  }, []);
  return list;
}
