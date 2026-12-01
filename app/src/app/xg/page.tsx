import type { Metadata } from "next";
import model from "@/data/xg-model.json";
import type { XgModel } from "@/lib/xg-model";
import { XgPlayground } from "./xg-playground";

export const metadata: Metadata = { title: "xG playground" };

const pct = (v: number) => v.toFixed(4);

export default function XgPage() {
  const m = model as unknown as XgModel;
  const ev = m.evaluation;
  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="mb-6">
        <h1 className="caps text-4xl leading-none font-bold sm:text-5xl">xG playground</h1>
        <p className="mt-3 max-w-[72ch] text-ink-2">
          Drag the shooter, the goalkeeper and the defenders, and watch the chance of a goal change. This is the
          project&apos;s own xG model, trained on {m.training_shots.toLocaleString("en-GB")} shots from StatsBomb
          open data and running in your browser.
        </p>
      </header>

      <XgPlayground model={m} />

      <section aria-labelledby="about-h" className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded border border-line bg-surface p-4 sm:p-5">
          <h2 id="about-h" className="caps text-[15px] font-bold">
            About the model
          </h2>
          <div className="mt-3 space-y-3 text-sm text-ink-2">
            <p>
              A logistic regression on shot distance and angle, where the defenders and the goalkeeper stand
              (from StatsBomb&apos;s shot freeze frames), body part, technique and how the move started. Penalties
              are left out. The playground uses the logistic model because each factor&apos;s effect can be read
              straight off it. The gradient-boosted model behind the app&apos;s shot maps uses the same inputs.
            </p>
            <p>
              The model never sees things that matter to a real chance: which foot, how hard the ball was struck,
              deflections, or how much time the shooter had. Treat it as an average chance from that spot, not a
              verdict on a single shot.
            </p>
          </div>
        </div>
        <div className="rounded border border-line bg-surface p-4 sm:p-5">
          <h2 className="caps text-[15px] font-bold">How it compares</h2>
          <p className="mt-3 text-sm text-ink-2">
            Scored out of fold (each shot by a model that never saw its match) on {ev.shots.toLocaleString("en-GB")}{" "}
            non-penalty shots, against StatsBomb&apos;s own xG for the same shots. Lower is better.
          </p>
          <table className="mt-3 w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line text-left">
                <th scope="col" className="caps pb-2 text-[11.5px] font-semibold text-ink-3">
                  Model
                </th>
                <th scope="col" className="caps pb-2 text-right text-[11.5px] font-semibold text-ink-3">
                  Brier score
                </th>
                <th scope="col" className="caps pb-2 text-right text-[11.5px] font-semibold text-ink-3">
                  Log loss
                </th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["logistic", "Ours, logistic (this page)"],
                  ["gbm", "Ours, gradient boosting"],
                  ["statsbomb", "StatsBomb xG"],
                ] as const
              ).map(([k, label]) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {label}
                  </th>
                  <td className="tnum py-2 text-right">{pct(ev.brier[k])}</td>
                  <td className="tnum py-2 text-right">{pct(ev.log_loss[k])}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-ink-3">
            StatsBomb&apos;s model is slightly better on both measures. Model {m.version}, exported{" "}
            {m.exported_at.slice(0, 10)}.
          </p>
        </div>
      </section>
    </div>
  );
}
