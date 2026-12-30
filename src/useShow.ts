import { useEffect, useRef, useState, type RefObject } from "react";
import type { Show } from "./show";
import { useSettings } from "./using";

/** Starts the visuals on a canvas, and stops them when it goes. `onTrouble` is for when they can't go on. */
export function useShow(canvas: RefObject<HTMLCanvasElement | null>, say: (text: string) => void, onTrouble: (text: string) => void) {
  const [show, setShow] = useState<Show | null>(null);
  const latest = useRef({ say, onTrouble });
  latest.current = { say, onTrouble };
  useEffect(() => {
    let closed = false;
    let made: Show | null = null;
    const trouble = (text: string) => latest.current.onTrouble(text);
    import("./show")
      .then(({ Show }) => {
        if (closed) return;
        made = new Show(
          canvas.current!,
          (text) => latest.current.say(text),
          () => trouble("The visuals stopped. Open them again to carry on."),
        );
        setShow(made);
      })
      .catch(() => closed || trouble("This PC’s graphics can’t draw the visuals."));
    const resize = () => made?.resize();
    window.addEventListener("resize", resize);
    return () => {
      closed = true;
      window.removeEventListener("resize", resize);
      made?.stop();
    };
  }, [canvas]);
  // The rest is looked at as each picture is drawn.
  const { viSharp } = useSettings();
  useEffect(() => show?.resize(), [show, viSharp]);
  return show;
}
