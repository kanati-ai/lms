import { type ActionResult, defineScreens } from "kanati-lms/add-on";
import { Form } from "react-router";

/** The screens of the add-on that asks for little (tests only). */
function AdminPage({ data, result }: { data: unknown; result?: ActionResult }) {
  const d = data as { courses: string[] };
  const tries: [string, string][] = [
    ["contact", "Read contact details"],
    ["email", "Send an email"],
    ["file", "Keep a file"],
    ["elsewhere", "Contact another address"],
  ];
  return (
    <div className="space-y-3.5" data-asks-little="">
      {result && (
        <p
          role={result.ok ? "status" : "alert"}
          className={`k-note ${result.ok ? "k-note-ok" : "k-note-bad"}`}
        >
          {result.message}
        </p>
      )}
      <section className="k-card p-5" aria-labelledby="asks-little-h">
        <h2 id="asks-little-h" className="k-ct">
          {d.courses.length} {d.courses.length === 1 ? "course" : "courses"}
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {tries.map(([intent, label]) => (
            <Form method="post" key={intent}>
              <input type="hidden" name="intent" value={intent} />
              <button type="submit" className="k-btn k-btn-alt">
                {label}
              </button>
            </Form>
          ))}
        </div>
      </section>
    </div>
  );
}

export default defineScreens({ AdminPage });
