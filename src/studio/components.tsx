import React, { useEffect, useId, useRef, useState } from "react";
import { useFetchClient } from "../client";
import {
  Content,
  Kind,
  Media,
  errorMessage,
  imageOf,
  isPublished,
} from "./content";
import { Icon } from "./icons";
export function mediaSrc(media?: Media) {
  return media?.url;
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactElement;
}) {
  const id = useId();
  return (
    <div className={`nw-field ${error ? "has-error" : ""}`}>
      <label id={`${id}-label`} htmlFor={id}>
        {label}
      </label>
      {React.cloneElement(
        children as React.ReactElement<Record<string, unknown>>,
        {
          id,
          "aria-labelledby": `${id}-label`,
          "aria-invalid": !!error,
          "aria-describedby": error || hint ? `${id}-hint` : undefined,
        },
      )}
      {(error || hint) && <small id={`${id}-hint`}>{error || hint}</small>}
    </div>
  );
}
export function Status({ item }: { item: Content }) {
  return (
    <span className={`nw-status ${isPublished(item) ? "published" : ""}`}>
      <span />
      {item.status === "modified"
        ? "Unpublished changes"
        : isPublished(item)
          ? "Published"
          : "Draft"}
    </span>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => previous?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="nw-modal"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="nw-modal-head">
        <h2 id={id}>{title}</h2>
        <button
          className="nw-icon-button"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function Thumbnail({ item, kind }: { item: Content; kind: Kind }) {
  return (
    <span className={`nw-thumbnail ${kind}`}>
      {imageOf(item) ? (
        <img src={mediaSrc(imageOf(item))} alt="" />
      ) : (
        <Icon name={kind === "product" ? "box" : "book"} />
      )}
    </span>
  );
}
export function Empty({
  kind,
  onCreate,
}: {
  kind: Kind;
  onCreate: () => void;
}) {
  return (
    <div className="nw-empty">
      <span className="nw-empty-icon">
        <Icon name={kind === "product" ? "box" : "book"} size={30} />
      </span>
      <h2>
        {kind === "product"
          ? "Your collection starts here"
          : "Every good story starts somewhere"}
      </h2>
      <p>
        {kind === "product"
          ? "Add your first product and give it a place to shine."
          : "Share something useful. Your first article is a few simple steps away."}
      </p>
      <button className="nw-button primary" onClick={onCreate}>
        <Icon name="plus" size={17} />
        {kind === "product"
          ? "Add your first product"
          : "Write your first article"}
      </button>
    </div>
  );
}
export function Upload({
  client,
  value,
  onChange,
  onError,
  disabled,
  onBusy,
}: {
  onBusy: (busy: boolean) => void;
  client: ReturnType<typeof useFetchClient>;
  value?: Media;
  onChange: (media: Media | undefined) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const [uploading, setUploading] = useState(false),
    [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList | null) {
    if (disabled || uploading || !files?.length) return;
    const file = files[0];
    if (files.length > 1) {
      onError("Choose one image at a time.");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      onError("Choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onError("This image is a little large. Choose one smaller than 10 MB.");
      return;
    }
    setUploading(true);
    onBusy(true);
    try {
      const body = new FormData();
      body.append("files", file);
      const { data } = await client.post<Media[]>("/api/upload", body);
      if (!data?.[0]?.id)
        throw new Error("The upload did not finish. Try again.");
      onChange(data[0]);
    } catch (error) {
      onError(errorMessage(error));
    } finally {
      setUploading(false);
      onBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="nw-upload-wrap">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        disabled={disabled || uploading}
        onChange={(e) => upload(e.target.files)}
      />
      <button
        type="button"
        className={`nw-upload ${drag ? "dragging" : ""} ${value ? "has-image" : ""}`}
        disabled={disabled || uploading}
        aria-label={value ? "Replace image" : "Upload image"}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void upload(e.dataTransfer.files);
        }}
      >
        {value ? (
          <>
            <img
              src={mediaSrc(value)}
              alt={value.alternativeText || "Selected image"}
            />
            <span>{uploading ? "Uploading…" : "Click or drop to replace"}</span>
          </>
        ) : (
          <>
            <span className="nw-upload-icon">
              <Icon name="upload" size={23} />
            </span>
            <strong>
              {uploading ? "Uploading your image…" : "Drop your image here"}
            </strong>
            <span>
              or <u>browse files</u>
            </span>
            <small>JPG, PNG or WebP · Up to 10 MB</small>
          </>
        )}
      </button>
      {value && (
        <button
          type="button"
          className="nw-remove-image"
          disabled={disabled || uploading}
          onClick={() => onChange(undefined)}
        >
          Remove image
        </button>
      )}
      <span className="nw-sr-only" role="status">
        {uploading ? "Uploading image" : ""}
      </span>
    </div>
  );
}
