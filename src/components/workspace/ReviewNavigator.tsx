"use client";
import { useState } from "react";
export interface ReviewItem {
  id: string;
  label: string;
  answer?: string;
  done: boolean;
}
export function ReviewNavigator({
  items,
  selected,
  onSelect,
  revisit,
  onRevisit,
}: {
  items: ReviewItem[];
  selected: string;
  onSelect: (id: string) => void;
  revisit: string[];
  onRevisit: (ids: string[]) => void;
}) {
  const [overview, setOverview] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [recent, setRecent] = useState<string[]>([]);
  const index = Math.max(
    0,
    items.findIndex((x) => x.id === selected),
  );
  const select = (id: string) => {
    if (selected)
      setRecent((current) =>
        [selected, ...current.filter((candidate) => candidate !== selected)].slice(0, 5),
      );
    onSelect(id);
  };
  return (
    <section className="review-navigation">
      <div className="ui-row">
        <button
          disabled={index === 0}
          onClick={() => select(items[index - 1].id)}
        >
          Previous
        </button>
        <span>
          Item {items.length ? index + 1 : 0} of {items.length}
        </span>
        <button
          disabled={index >= items.length - 1}
          onClick={() => select(items[index + 1].id)}
        >
          Next
        </button>
        <label>
          Jump to{" "}
          <input
            aria-label="Jump to item"
            type="number"
            min={1}
            max={items.length}
            value={items.length ? index + 1 : 0}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n <= items.length) select(items[n - 1].id);
            }}
          />
        </label>
        <button className="overview-toggle" onClick={() => setOverview(!overview)} aria-expanded={overview} aria-pressed={overview}>
          Overview & search
        </button>
        <button
          disabled={!selected}
          aria-pressed={revisit.includes(selected)}
          onClick={() =>
            onRevisit(
              revisit.includes(selected)
                ? revisit.filter((x) => x !== selected)
                : [...revisit, selected],
            )
          }
        >
          {revisit.includes(selected)
            ? "Marked for revisit"
            : "Mark for revisit"}
        </button>
      </div>
      {overview && (
        <div className="review-overview">
          {recent.length > 1 && (
            <div className="recent-review-items" aria-label="Recently viewed items">
              <strong>Recently viewed</strong>
              {recent.slice(1).map((id) => {
                const item = items.find((candidate) => candidate.id === id);
                return item ? (
                  <button key={id} onClick={() => select(id)}>
                    {items.indexOf(item) + 1}. {item.label}
                  </button>
                ) : null;
              })}
            </div>
          )}
          <div className="ui-row">
            <input
              aria-label="Search questions and answers"
              placeholder="Search questions and answers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              aria-label="Filter items"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All</option>
              <option value="open">Unanswered / unresolved</option>
              <option value="done">Answered / resolved</option>
              <option value="revisit">Needs revisit</option>
            </select>
          </div>
          {items
            .filter(
              (x) =>
                (x.label + " " + (x.answer || ""))
                  .toLowerCase()
                  .includes(search.toLowerCase()) &&
                (filter === "all" ||
                  (filter === "open" && !x.done) ||
                  (filter === "done" && x.done) ||
                  (filter === "revisit" && revisit.includes(x.id))),
            )
            .map((x) => (
              <button
                className="overview-item"
                key={x.id}
                aria-current={x.id === selected ? "true" : undefined}
                onClick={() => {
                  select(x.id);
                  setOverview(false);
                }}
              >
                {items.indexOf(x) + 1}. {x.label}
                <small>
                  {x.done ? "Answered / resolved" : "Needs attention"}
                  {revisit.includes(x.id) ? " · revisit" : ""}
                </small>
              </button>
            ))}
        </div>
      )}
    </section>
  );
}
