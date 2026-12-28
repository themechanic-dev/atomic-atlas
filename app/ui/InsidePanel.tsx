// The panel of the "Inside" view: the weapon, its four numbers, its parts one by one, and the
// button that has the voice explain them all.

import { insideWeapons } from '../data/anatomy';
import { COUNTRIES } from '../data/catalog';
import { footNote, headlineFacts, partNote, partTitle, weaponLine } from '../inside/narration';
import { t } from '../i18n';
import { openExternal } from '../lib/platform';
import { explainPart, insideAnatomy, insidePart, insideTouring, insideWeapon, openInsideWeapon, startTour, stopInside } from '../state/inside';
import { settings } from '../state/settings';
import { voiceStatus } from '../state/voice';
import { Icon } from './controls';

/** A number keeps its unit on its line; a range ("100–300 kt") may go on two lines after its dash. */
function breakable(value: string): string {
  return value.replace(/ /g, '\u00a0').replace(/–\u00a0/g, '– ');
}

export function InsidePanel() {
  void settings.value;
  const weapon = insideWeapon.value;
  const anatomy = insideAnatomy.value;
  const lit = insidePart.value;
  const touring = insideTouring.value;
  const weapons = insideWeapons();
  if (!weapon || !anatomy) return null;
  const kicker =
    weapon.category === 'bomb'
      ? 'inside.title.bomb'
      : weapon.category === 'torpedo'
        ? 'inside.title.torpedo'
        : 'inside.title.missile';
  return (
    <section class="panel-section inside-panel" data-testid="inside-panel">
      <h2 class="panel-title">{t(kicker)}</h2>
      {weapons.length > 1 ? (
        <select
          class="select select-wide"
          value={weapon.id}
          onChange={(event) => openInsideWeapon(event.currentTarget.value)}
          aria-label={t('inside.weapon')}
          data-testid="inside-select"
        >
          {COUNTRIES.filter((c) => weapons.some((w) => w.country === c)).map((country) => (
            <optgroup key={country} label={t(`country.${country}`)}>
              {weapons
                .filter((w) => w.country === country)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {t(`category.${w.category}`)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      ) : null}
      <div class="inside-name" data-testid="inside-name">
        {weapon.name}
      </div>
      <div class="inside-sub">{weaponLine(weapon)}</div>
      <dl class="inside-facts" data-testid="inside-facts">
        {headlineFacts(anatomy, weapon).map((fact) => (
          <div key={fact.id}>
            <dd>{breakable(fact.value)}</dd>
            <dt>{fact.label}</dt>
          </div>
        ))}
      </dl>

      <button
        type="button"
        class={`btn btn-wide inside-tour${touring ? '' : ' btn-primary'}`}
        onClick={() => (touring ? stopInside() : void startTour())}
        aria-pressed={touring}
        data-testid="inside-tour"
      >
        <Icon name={touring ? 'stop' : 'play'} />
        {t(touring ? 'inside.tour.stop' : 'inside.tour')}
      </button>
      {voiceStatus.value?.installed ? null : <p class="inside-novoice">{t('inside.novoice')}</p>}

      <ol class="inside-parts" data-testid="inside-parts">
        {anatomy.parts.map((part, i) => {
          const title = partTitle(anatomy, weapon, part);
          return (
            <li key={part.id} class={part.id === lit ? 'is-lit' : ''}>
              <button type="button" onClick={() => void explainPart(part.id)} aria-label={t('inside.listen', { part: title })} data-testid={`inside-part-${part.id}`}>
                <span class="inside-n" aria-hidden="true">
                  {i + 1}
                </span>
                <span class="inside-text">
                  <b>{title}</b>
                  <small>{partNote(anatomy, weapon, part)}</small>
                </span>
                <span class="inside-speaker" aria-hidden="true">
                  <Icon name="speaker" size={17} />
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <p class="inside-foot" data-testid="inside-foot">
        {footNote(anatomy, weapon)}
      </p>
      <details class="inside-sources">
        <summary>{t('inside.sources')}</summary>
        <ul>
          {anatomy.sources.map((s) => (
            <li key={s.url}>
              <a
                href={s.url}
                onClick={(event) => {
                  event.preventDefault();
                  openExternal(s.url);
                }}
              >
                {s.title}
              </a>{' '}
              · {s.publisher}, {s.date}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
