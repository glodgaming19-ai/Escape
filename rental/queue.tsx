"use client";
import { useEffect, useState } from "react";
import { api, money } from "./catalog";
export function Queue({ role }: { role: string }) {
  const [rows, setRows] = useState<Record<string, string>[]>(),
    [error, setError] = useState("");
  useEffect(() => {
    api("queue")
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <main className="shell stack">
      <div className="between">
        <h2>Escape • {role}</h2>
        <button
          className="icon"
          onClick={async () => {
            await fetch("/api/admin", {
              method: "POST",
              body: JSON.stringify({ action: "logout" }),
            });
            location.replace("/admin/login");
          }}
        >
          Sign out
        </button>
      </div>
      {error ||
        (!rows ? (
          <div className="skeleton" />
        ) : !rows.length ? (
          <p>Your queue is empty. Refresh to check for updates.</p>
        ) : (
          rows.map((r, i) => (
            <article className="panel" key={i}>
              {Object.entries(r).map(([name, value]) => (
                <p key={name}>
                  {name} •{" "}
                  {name === "paise" ? money(Number(value)) : String(value)}
                </p>
              ))}
            </article>
          ))
        ))}
    </main>
  );
}
