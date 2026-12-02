"use client";
import { StatusPill } from "./status-pill";
import { useState } from "react";
import { offers } from "../lib/content";
type Banner = (typeof offers)[number] & {
  mobile?: string;
  start?: string;
  end?: string;
};
type Props = {
  initial: Banner[];
  upload: string;
  busy: boolean;
  save: (rows: Banner[]) => void;
};
const fields = [
  ["title", "Headline"],
  ["text", "Description"],
  ["image", "Desktop image URL"],
  ["mobile", "Mobile image URL"],
  ["button", "Button label"],
  ["href", "Button destination"],
  ["start", "Start timestamp (ISO, optional)"],
  ["end", "End timestamp (ISO, optional)"],
] as const;
const blank = {
  title: "",
  text: "",
  image: "/hero.webp",
  button: "",
  href: "/book",
  active: false,
};
export function OfferEditor({ initial, upload, busy, save }: Props) {
  const [rows, setRows] = useState(initial);
  const [selected, select] = useState(initial.length ? 0 : -1);
  const [preview, setPreview] = useState(false);
  const row = rows[selected];
  function update(patch: Partial<Banner>) {
    setRows(rows.map((v, i) => (i === selected ? { ...v, ...patch } : v)));
  }
  function move(offset: number) {
    const to = selected + offset;
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    [next[selected], next[to]] = [next[to], next[selected]];
    setRows(next);
    select(to);
  }
  return (
    <form
      className="panel"
      onSubmit={(e) => {
        e.preventDefault();
        save(
          rows.map(({ mobile, start, end, ...v }) => ({
            ...v,
            ...(mobile ? { mobile } : {}),
            ...(start ? { start } : {}),
            ...(end ? { end } : {}),
          })),
        );
      }}
    >
      <h3>Manage promotional slides</h3>
      <div className="actions">
        <button
          type="button"
          className="button secondary"
          disabled={rows.length >= 40}
          onClick={() => {
            select(rows.length);
            setRows([...rows, { ...blank }]);
          }}
        >
          Add Slide
        </button>
        {row && (
          <>
            <button
              type="button"
              className="button secondary"
              disabled={selected === 0}
              onClick={() => move(-1)}
            >
              Move Up
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={selected === rows.length - 1}
              onClick={() => move(1)}
            >
              Move Down
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                if (confirm("Remove this slide?")) {
                  setRows(rows.filter((_, i) => i !== selected));
                  select(Math.min(selected, rows.length - 2));
                }
              }}
            >
              Remove
            </button>
          </>
        )}
      </div>
      {rows.length > 0 && (
        <label>
          Slide
          <select
            value={selected}
            onChange={(e) => select(Number(e.target.value))}
          >
            {rows.map((v, i) => (
              <option key={i} value={i}>
                {i + 1}. {v.title || "New slide"} {v.active ? "" : "(inactive)"}
              </option>
            ))}
          </select>
        </label>
      )}
      {row && (
        <>
          <p>
            <StatusPill value={row.active ? "active" : "inactive"} />
          </p>
          {fields.map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                required={["title", "text", "image", "button", "href"].includes(
                  key,
                )}
                value={row[key] || ""}
                onChange={(e) => update({ [key]: e.target.value })}
              />
            </label>
          ))}
          {upload && (
            <div className="actions">
              <button
                className="button secondary"
                type="button"
                onClick={() => update({ image: upload })}
              >
                Use upload for desktop
              </button>
              <button
                className="button secondary"
                type="button"
                onClick={() => update({ mobile: upload })}
              >
                Use upload for mobile
              </button>
            </div>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={row.active}
              onChange={(e) => update({ active: e.target.checked })}
            />
            Active
          </label>
          <button
            className="button secondary"
            type="button"
            onClick={() => setPreview(!preview)}
          >
            {preview ? "Hide Preview" : "Preview Banner"}
          </button>
          {preview && (
            <article className="panel">
              <img
                className="upload-preview"
                src={row.image}
                alt="Desktop banner preview"
              />
              <h3>{row.title}</h3>
              <p>{row.text}</p>
              <span>{row.button}</span>
            </article>
          )}
        </>
      )}
      <button className="button" disabled={busy}>
        Save Slides
      </button>
    </form>
  );
}
