import { Fragment } from "react";

/** Plain text only: `code` spans become <code>; everything else is rendered as an inert text node. */
export function InlineCodeText({ text }: { text: string }) {
  return (
    <>
      {text.split("`").map((part, i) =>
        i % 2 === 1 ? <code key={i}>{part}</code> : <Fragment key={i}>{part}</Fragment>,
      )}
    </>
  );
}
