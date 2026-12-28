import React, { useMemo, useRef, useState } from "react";
import {
  createEditor,
  Descendant,
  Editor,
  Element,
  Node,
  Range,
  Text,
  Transforms,
} from "slate";
import {
  Editable,
  ReactEditor,
  RenderElementProps,
  RenderLeafProps,
  Slate,
  withReact,
} from "slate-react";
import { withHistory } from "slate-history";
export { RichContent } from "./RichContent";

type StudioText = { text: string; bold?: boolean; italic?: boolean };
type StudioElement = {
  type: "paragraph" | "heading" | "subheading" | "quote" | "bullet" | "link";
  url?: string;
  children: (StudioText | StudioElement)[];
};
declare module "slate" {
  interface CustomTypes {
    Editor: import("slate").BaseEditor &
      ReactEditor &
      import("slate-history").HistoryEditor;
    Element: StudioElement;
    Text: StudioText;
  }
}
function inline(text: string): (StudioText | StudioElement)[] {
  const parts = text.split(
    /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g,
  );
  return parts.map((part) => {
    if (part.startsWith("***") && part.endsWith("***"))
      return { text: part.slice(3, -3), bold: true, italic: true };
    if (part.startsWith("**") && part.endsWith("**"))
      return { text: part.slice(2, -2), bold: true };
    if (part.startsWith("*") && part.endsWith("*"))
      return { text: part.slice(1, -1), italic: true };
    const match = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (match)
      return { type: "link", url: match[2], children: [{ text: match[1] }] };
    return { text: part };
  });
}
function deserialize(value: string): Descendant[] {
  return (value || "").split("\n").map((line) => {
    const match = line.match(/^(### |## |# |> |- )(.*)$/);
    const type: StudioElement["type"] = !match
      ? "paragraph"
      : match[1] === "### "
        ? "subheading"
        : match[1].includes("#")
          ? "heading"
          : match[1] === "> "
            ? "quote"
            : "bullet";
    return { type, children: inline(match ? match[2] : line) };
  });
}
function serialize(nodes: Descendant[]): string {
  const serializeInline = (node: Descendant): string => {
    if (Text.isText(node)) {
      let value = node.text;
      if (node.bold && value) value = `**${value}**`;
      if (node.italic && value) value = `*${value}*`;
      return value;
    }
    if (node.type === "link") return `[${Node.string(node)}](${node.url})`;
    return node.children.map(serializeInline).join("");
  };
  return nodes
    .map((node) => {
      if (Text.isText(node)) return serializeInline(node);
      const prefix = {
        paragraph: "",
        heading: "## ",
        subheading: "### ",
        quote: "> ",
        bullet: "- ",
        link: "",
      }[node.type];
      return prefix + node.children.map(serializeInline).join("");
    })
    .join("\n");
}
function RenderElement({ attributes, children, element }: RenderElementProps) {
  switch (element.type) {
    case "heading":
      return <h2 {...attributes}>{children}</h2>;
    case "subheading":
      return <h3 {...attributes}>{children}</h3>;
    case "quote":
      return <blockquote {...attributes}>{children}</blockquote>;
    case "bullet":
      return (
        <div {...attributes} className="nw-rich-bullet">
          {children}
        </div>
      );
    case "link":
      return (
        <a
          {...attributes}
          href={element.url}
          onClick={(e) => e.preventDefault()}
        >
          {children}
        </a>
      );
    default:
      return <p {...attributes}>{children}</p>;
  }
}
function Leaf({ attributes, children, leaf }: RenderLeafProps) {
  if (leaf.bold) children = <strong>{children}</strong>;
  if (leaf.italic) children = <em>{children}</em>;
  return <span {...attributes}>{children}</span>;
}
export function RichText({
  value,
  onChange,
  id,
  disabled = false,
  ...accessibility
}: {
  value: string;
  onChange: (value: string) => void;
  id: string;
  disabled?: boolean;
  "aria-labelledby"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const editor = useMemo(() => {
    const e = withHistory(withReact(createEditor()));
    const { isInline } = e;
    e.isInline = (element) => element.type === "link" || isInline(element);
    return e;
  }, []);
  const [linkOpen, setLinkOpen] = useState(false),
    [url, setUrl] = useState(""),
    [linkError, setLinkError] = useState("");
  const savedSelection = useRef<Range | null>(null);
  const toggleMark = (mark: "bold" | "italic") => {
    const active = Editor.marks(editor)?.[mark];
    if (active) Editor.removeMark(editor, mark);
    else Editor.addMark(editor, mark, true);
    ReactEditor.focus(editor);
  };
  const toggleBlock = (type: StudioElement["type"]) => {
    const [active] = Editor.nodes(editor, {
      match: (n) => Element.isElement(n) && n.type === type,
    });
    Transforms.setNodes(
      editor,
      { type: active ? "paragraph" : type },
      { match: (n) => Element.isElement(n) && Editor.isBlock(editor, n) },
    );
    ReactEditor.focus(editor);
  };
  const insertLink = () => {
    try {
      if (!/^https?:$/.test(new URL(url).protocol)) throw Error();
    } catch {
      setLinkError("Use a complete link starting with https://.");
      return;
    }
    if (savedSelection.current)
      Transforms.select(editor, savedSelection.current);
    const [existing] = Editor.nodes(editor, {
      match: (n) => Element.isElement(n) && n.type === "link",
    });
    if (existing)
      Transforms.unwrapNodes(editor, {
        match: (n) => Element.isElement(n) && n.type === "link",
      });
    const link: StudioElement = {
      type: "link",
      url,
      children: [
        {
          text:
            !editor.selection || Range.isCollapsed(editor.selection) ? url : "",
        },
      ],
    };
    if (editor.selection && !Range.isCollapsed(editor.selection))
      Transforms.wrapNodes(editor, link, { split: true });
    else Transforms.insertNodes(editor, link);
    Transforms.collapse(editor, { edge: "end" });
    setLinkOpen(false);
    setUrl("");
    setLinkError("");
    ReactEditor.focus(editor);
  };
  return (
    <div className="nw-richtext">
      <Slate
        editor={editor}
        initialValue={deserialize(value)}
        onChange={(nodes) => {
          if (editor.operations.some((op) => op.type !== "set_selection"))
            onChange(serialize(nodes));
        }}
      >
        <div className="nw-toolbar" role="toolbar" aria-label="Text formatting">
          <button
            type="button"
            title="Bold"
            aria-label="Bold"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMark("bold")}
          >
            <b>B</b>
          </button>
          <button
            type="button"
            title="Italic"
            aria-label="Italic"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleMark("italic")}
          >
            <i>I</i>
          </button>
          <span />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleBlock("heading")}
          >
            Heading
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleBlock("bullet")}
          >
            List
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => toggleBlock("quote")}
          >
            Quote
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              savedSelection.current = editor.selection;
              setLinkOpen(!linkOpen);
            }}
          >
            Link
          </button>
          <button
            type="button"
            aria-label="Undo"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.undo()}
          >
            Undo
          </button>
        </div>
        {linkOpen && (
          <div className="nw-link-input">
            <input
              type="url"
              aria-label="Link address"
              placeholder="https://example.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  insertLink();
                }
              }}
            />
            <button type="button" className="nw-button" onClick={insertLink}>
              Add link
            </button>
            {linkError && <small role="alert">{linkError}</small>}
          </div>
        )}
        <Editable
          readOnly={disabled}
          id={id}
          {...accessibility}
          className="nw-wysiwyg"
          renderElement={(props) => <RenderElement {...props} />}
          renderLeaf={(props) => <Leaf {...props} />}
          placeholder="Start writing your story…"
          spellCheck
          onKeyDown={(e) => {
            if (
              (e.metaKey || e.ctrlKey) &&
              ["b", "i"].includes(e.key.toLowerCase())
            ) {
              e.preventDefault();
              toggleMark(e.key.toLowerCase() === "b" ? "bold" : "italic");
            }
            if (e.key === "Enter" && !e.shiftKey) {
              const [block] = Editor.nodes(editor, {
                match: (n) => Element.isElement(n) && Editor.isBlock(editor, n),
              });
              if (
                block &&
                Element.isElement(block[0]) &&
                (block[0].type === "heading" || block[0].type === "subheading")
              ) {
                e.preventDefault();
                Transforms.splitNodes(editor, { always: true });
                Transforms.setNodes(
                  editor,
                  { type: "paragraph" },
                  {
                    match: (n) =>
                      Element.isElement(n) && Editor.isBlock(editor, n),
                  },
                );
              }
            }
          }}
        />
      </Slate>
      <div className="nw-editor-foot">
        {value.trim().split(/\s+/).filter(Boolean).length} words
        <span>Write naturally. Format with the toolbar.</span>
      </div>
    </div>
  );
}
