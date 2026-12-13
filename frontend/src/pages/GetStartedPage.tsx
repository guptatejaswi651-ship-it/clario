import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";

const CYCLE = [
  {
    title: "Upload",
    body: "Add your study material — notes, textbook pages or past-paper questions.",
  },
  {
    title: "Diagnose",
    body: "Clario checks what you genuinely understand and finds the gaps.",
  },
  {
    title: "Learn",
    body: "Concepts are explained simply, using your own material and examples.",
  },
  {
    title: "Practise",
    body: "Adaptive questions test your reasoning and correct misconceptions.",
  },
  {
    title: "Reassess",
    body: "Each topic is rechecked until you can explain and apply it yourself.",
  },
  {
    title: "Track progress",
    body: "See which concepts are secure and which need another pass.",
  },
];

const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "English",
  "Social Science",
];

function GetStartedPage() {
  const location = useLocation();
  const [classLevel, setClassLevel] = useState("10");
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (location.hash === "#how-it-works") {
      document
        .getElementById("how-it-works")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [location.hash]);

  function handleFileChange(file: File | null) {
    setError("");
    setSubmitted(false);
    if (!file) {
      setFileName("");
      setFileSize(0);
      return;
    }
    setFileName(file.name);
    setFileSize(file.size);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fileName) {
      setError("Choose your study material first, then start diagnosis.");
      return;
    }
    setError("");
    setSubmitted(true);
  }

  return (
    <div className="min-h-svh bg-white text-slate">
      <header className="mx-auto flex w-full max-w-4xl items-center justify-between px-6 py-6">
        <Link to="/" className="font-serif text-2xl font-semibold italic text-primary">
          Clario
        </Link>
        <Link
          to="/"
          className="rounded-full border border-slate/20 px-4 py-2 text-sm font-semibold hover:bg-primary-light"
        >
          Back to landing page
        </Link>
      </header>

      <main className="mx-auto w-full max-w-4xl px-6 pb-20">
        <p className="text-sm font-bold tracking-[0.18em] text-coral uppercase">
          For Classes 9–12
        </p>
        <h1 className="mt-3 font-serif text-5xl font-medium italic">
          Understand more. Memorise less.
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate/70">
          Turn your own study material into a personalised tutor that checks
          whether you truly understand a concept — instead of simply
          memorising answers.
        </p>

        <section
          id="how-it-works"
          aria-labelledby="how-it-works-heading"
          className="mt-14 scroll-mt-8"
        >
          <h2 id="how-it-works-heading" className="font-serif text-3xl italic">
            How Clario works
          </h2>
          <ol className="mt-6 grid gap-4 sm:grid-cols-2">
            {CYCLE.map((step, index) => (
              <li
                key={step.title}
                className="rounded-2xl border border-primary/20 bg-primary-light/50 p-5"
              >
                <p className="text-sm font-bold text-coral">
                  {String(index + 1).padStart(2, "0")}
                </p>
                <h3 className="mt-1 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 leading-relaxed text-slate/70">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="start-heading" className="mt-14">
          <h2 id="start-heading" className="font-serif text-3xl italic">
            Start learning
          </h2>
          <form
            onSubmit={handleSubmit}
            className="mt-6 space-y-5 rounded-3xl border border-slate/15 p-6 sm:p-8"
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="class-level" className="font-semibold">
                  Class
                </label>
                <select
                  id="class-level"
                  value={classLevel}
                  onChange={(event) => setClassLevel(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3"
                >
                  {["9", "10", "11", "12"].map((level) => (
                    <option key={level} value={level}>
                      Class {level}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="subject" className="font-semibold">
                  Subject
                </label>
                <select
                  id="subject"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate/25 bg-white px-4 py-3"
                >
                  {SUBJECTS.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="study-material" className="font-semibold">
                Your study material
              </label>
              <input
                id="study-material"
                type="file"
                accept=".pdf,.txt,.md,.png,.jpg,.jpeg"
                onChange={(event) => handleFileChange(event.target.files?.[0] ?? null)}
                className="mt-2 w-full rounded-xl border border-dashed border-primary/50 bg-primary-light/40 px-4 py-4"
              />
              {fileName ? (
                <p className="mt-2 text-sm text-slate/70">
                  Selected: {fileName} ({Math.max(1, Math.round(fileSize / 1024))} KB)
                </p>
              ) : null}
            </div>

            {error ? (
              <p role="alert" className="font-medium text-coral">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              className="rounded-full bg-primary px-7 py-3 font-semibold text-white hover:bg-primary/90"
            >
              Start diagnosis
            </button>
          </form>

          {submitted ? (
            <div
              role="status"
              className="mt-6 rounded-3xl border border-primary/30 bg-primary-light/60 p-6"
            >
              <h3 className="text-lg font-semibold">
                Ready to diagnose: {fileName}
              </h3>
              <p className="mt-2 leading-relaxed text-slate/75">
                Class {classLevel} · {subject}. In this prototype the file
                stays on your device and nothing is uploaded to a server. The
                diagnosis workspace — concept mapping and adaptive questions —
                is the next milestone.
              </p>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}

export default GetStartedPage;
