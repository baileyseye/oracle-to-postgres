import { Play } from 'lucide-react';
import { MODE_CARDS } from '../data/modes';
import { Container } from '../components/ui/Container';
import { Reveal } from '../components/ui/Reveal';

export function Modes() {
  return (
    <section className="relative py-24 sm:py-28" id="modes">
      <Container>
        <Reveal>
          <div className="max-w-2xl">
            <h2 className="font-display text-[clamp(2.1rem,4.6vw,3.9rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
              Режим переноса: initial-load
            </h2>
            <p className="mt-4 max-w-[62ch] text-[15px] leading-7 text-muted sm:text-base">
              Репозиторий показывает один сценарий переноса данных — initial-load
              через barge-spring-boot-starter. Он рассчитан на окно с остановкой
              писателей Oracle: strict-план, COPY с сохранением source id,
              отдельный commit на чанк и validation gate перед cutover.
            </p>
          </div>
        </Reveal>

        <Reveal delay={0.08}>
          <div className="mt-10 grid gap-4">
            {MODE_CARDS.map((card) => (
              <article
                className="panel relative overflow-hidden border-electric/35 bg-surface/55 p-5 sm:p-6"
                key={card.id}
              >
                <span
                  aria-hidden="true"
                  className="migration-line absolute inset-x-0 top-0"
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="status-led text-electric"
                    />
                    <span className="font-mono text-caption text-text">
                      {card.title}
                    </span>
                  </div>
                  <span className="rounded border border-electric/30 bg-electric/10 px-1.5 py-0.5 font-mono text-micro text-electric">
                    {card.badge}
                  </span>
                </div>
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
                  {card.summary}
                </p>
                <ul className="mt-4 grid gap-1.5 sm:grid-cols-2">
                  {card.facts.map((fact) => (
                    <li
                      className="flex items-start gap-2 font-mono text-micro leading-relaxed text-muted/75"
                      key={fact}
                    >
                      <span
                        aria-hidden="true"
                        className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-electric/80"
                      />
                      {fact}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-line bg-surface/35 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="max-w-[70ch]">
              <p className="font-mono text-micro text-electric">
                почему только initial-load
              </p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted/85">
                Остановка писателей даёт простой и проверяемый перенос: source
                guard проверяет idle-сессии и SCN, barge starter пишет COPY,
                ретраит transient-ошибки и сверяет агрегаты, SHA-256 checksums
                и sequences.
              </p>
            </div>
            <a
              className="inline-flex shrink-0 items-center gap-2 rounded-md border border-line bg-surface/60 px-3 py-2 font-mono text-micro text-muted transition-colors hover:border-electric/40 hover:text-text"
              href="#pipeline"
            >
              <Play aria-hidden="true" className="h-3 w-3" />
              к симуляции
            </a>
          </div>
        </Reveal>
      </Container>
    </section>
  );
}
