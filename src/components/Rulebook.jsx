import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ListBullets, MagnifyingGlass, X } from '@phosphor-icons/react';
import { RULEBOOK_SECTIONS, CANDIDATE_DISTRICT_DETAILS, CANDIDATE_B_DISTRICT_DETAILS } from '../game/rulebookContent.js';
import { searchRulebook } from '../game/rulebookSearch.js';

const entryTotal = RULEBOOK_SECTIONS.reduce((count, section) => count + section.entries.length, 0);
const entryDomId = id => 'rulebook-entry-' + id;

function ChapterNav({ sectionId, onSelect }) {
  return (
    <aside className="rulebook-sidebar">
      <h3><ListBullets size={18} /> 목차</h3>
      <nav className="rulebook-chapters" aria-label="롤북 목차">
        {RULEBOOK_SECTIONS.map((section, index) => (
          <button
            key={section.id}
            type="button"
            className={section.id === sectionId ? 'selected' : ''}
            aria-current={section.id === sectionId ? 'page' : undefined}
            onClick={() => onSelect(section.id)}
          >
            <span className="rulebook-chapter-number">{String(index + 1).padStart(2, '0')}</span>
            <span className="rulebook-chapter-label">{section.title}<small>{section.entries.length}개 항목</small></span>
            <ArrowRight className="rulebook-chapter-arrow" size={16} />
          </button>
        ))}
      </nav>
    </aside>
  );
}

function EntryCard({ entry, mapId }) {
  const districtDetails = mapId === 'b' ? CANDIDATE_B_DISTRICT_DETAILS : mapId === 'a' ? CANDIDATE_DISTRICT_DETAILS : [];
  const imageUrl = entry.illustration
    ? import.meta.env.BASE_URL + 'rulebook/' + entry.illustration + '.webp'
    : null;
  return (
    <article className="rulebook-entry" id={entryDomId(entry.id)} tabIndex={-1} aria-labelledby={entryDomId(entry.id) + '-title'}>
      <div className="rulebook-entry-heading">
        <h3 id={entryDomId(entry.id) + '-title'}>{entry.title}</h3>
        <p>{entry.summary}</p>
      </div>
      {imageUrl && (
        <figure className="rulebook-figure">
          <img src={imageUrl} alt={entry.alt || entry.title + ' 설명 삽화'} loading="lazy" decoding="async" width="960" height="540" />
          {entry.caption && <figcaption>{entry.caption}</figcaption>}
        </figure>
      )}
      <div className="rulebook-body-copy">
        {entry.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
        {entry.id === 'districts' && districtDetails.map((paragraph, index) => <p key={'candidate-' + index}>{paragraph}</p>)}
        {entry.steps?.length > 0 && (
          <ol className="rulebook-steps">{entry.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        )}
      </div>
      {entry.keywords?.length > 0 && <p className="rulebook-related"><span>관련 용어</span>{entry.keywords.join(' · ')}</p>}
    </article>
  );
}

export default function Rulebook({ onClose, mapId = 'classic' }) {
  const [query, setQuery] = useState('');
  const [sectionId, setSectionId] = useState(RULEBOOK_SECTIONS[0].id);
  const [focusEntry, setFocusEntry] = useState(null);
  const panelRef = useRef(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);
  const activeSection = RULEBOOK_SECTIONS.find(section => section.id === sectionId) || RULEBOOK_SECTIONS[0];
  const searching = Boolean(query.trim());
  const results = useMemo(() => searchRulebook(query, mapId), [query, mapId]);

  useEffect(() => {
    const returnFocus = document.activeElement;
    if (window.matchMedia('(pointer: coarse)').matches) {
      panelRef.current?.querySelector('.rulebook-close')?.focus({ preventScroll: true });
    } else {
      inputRef.current?.focus({ preventScroll: true });
    }
    return () => {
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      else document.querySelector('[aria-label="게임 롤북"]')?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    if (focusEntry && !searching) {
      const item = document.getElementById(entryDomId(focusEntry.id));
      if (item) {
        item.scrollIntoView({ block: 'start' });
        item.focus({ preventScroll: true });
      }
    } else {
      scroll.scrollTop = 0;
    }
  }, [sectionId, searching, focusEntry]); // Keep navigation within the open rulebook.

  const selectChapter = id => {
    setSectionId(id);
    setFocusEntry(null);
    setQuery('');
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const selectEntry = result => {
    setSectionId(result.sectionId);
    setFocusEntry({ id: result.entryId });
    setQuery('');
  };

  const onPanelKeyDown = event => {
    // The keyboard shortcuts used to operate the car must stay inactive here.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...panelRef.current.querySelectorAll('button:not(:disabled),input,select,a[href],[tabindex="0"]')]
      .filter(element => element.getClientRects().length);
    if (!items.length) return;
    const first = items[0];
    const last = items.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="panel-backdrop rulebook-backdrop" onPointerDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="game-panel rulebook-panel" role="dialog" aria-modal="true" aria-labelledby="rulebook-title" ref={panelRef} onKeyDown={onPanelKeyDown}>
        <header className="rulebook-header">
          <div className="rulebook-header-main">
            <div className="rulebook-bookmark"><BookOpen size={25} weight="duotone" /></div>
            <div>
              <p className="rulebook-overline">포트 모로 · 배달원의 안내서</p>
              <h2 id="rulebook-title">게임 롤북</h2>
              <p className="rulebook-subtitle">운전, 심부름, 거리와 블루스까지 한눈에.</p>
            </div>
            <button type="button" className="rulebook-close" aria-label="게임 롤북 닫기" onClick={onClose}><X size={21} /></button>
          </div>
          <div className="rulebook-search-row">
            <div className="rulebook-search">
              <MagnifyingGlass aria-hidden="true" size={21} />
              <input
                ref={inputRef}
                type="search"
                aria-label="롤북 통합 검색"
                placeholder="기능, 조작, 심부름, 화음 검색"
                value={query}
                onChange={event => {
                  setFocusEntry(null);
                  setQuery(event.target.value);
                  if (scrollRef.current) scrollRef.current.scrollTop = 0;
                }}
              />
              {query && <button type="button" aria-label="검색어 지우기" onClick={() => { setQuery(''); inputRef.current?.focus(); }}><X size={17} /></button>}
            </div>
            <span className="rulebook-count">{RULEBOOK_SECTIONS.length}개 장 · {entryTotal}개 항목</span>
          </div>
          <label className="rulebook-mobile-nav">
            <ListBullets aria-hidden="true" size={19} />
            <span>목차</span>
            <select aria-label="롤북 장 선택" value={sectionId} onChange={event => selectChapter(event.target.value)}>
              {RULEBOOK_SECTIONS.map((section, index) => <option key={section.id} value={section.id}>{index + 1}. {section.title}</option>)}
            </select>
          </label>
        </header>
        <div className="rulebook-layout">
          <ChapterNav sectionId={searching ? null : activeSection.id} onSelect={selectChapter} />
          <div className="rulebook-scroll" ref={scrollRef}>
            {searching ? (
              <section className="rulebook-search-results" aria-labelledby="rulebook-results-title">
                <div className="rulebook-section-heading">
                  <h2 id="rulebook-results-title">검색 결과</h2>
                  <p role="status" aria-live="polite"><strong>{results.length}개</strong>의 항목을 찾았습니다.</p>
                </div>
                {results.length > 0 ? (
                  <ul className="rulebook-result-list">
                    {results.map(result => (
                      <li key={result.sectionId + '/' + result.entryId}>
                        <button type="button" onClick={() => selectEntry(result)}>
                          <div>
                            <span>{result.sectionTitle}</span>
                            <h3>{result.title}</h3>
                            <p>{result.summary}</p>
                            {result.excerpt && result.excerpt !== result.summary && <p className="rulebook-result-excerpt">{result.excerpt}</p>}
                          </div>
                          <ArrowRight aria-hidden="true" size={19} />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="rulebook-empty">
                    <MagnifyingGlass size={30} weight="light" />
                    <h3>검색 결과가 없습니다.</h3>
                    <p>다른 용어를 검색하거나 목차에서 원하는 내용을 찾아보세요.</p>
                    <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>검색어 지우기</button>
                  </div>
                )}
              </section>
            ) : (
              <section aria-label={activeSection.title}>
                <div className="rulebook-section-heading">
                  <span className="rulebook-section-index">제 {RULEBOOK_SECTIONS.indexOf(activeSection) + 1}장</span>
                  <h2>{activeSection.title}</h2>
                  <p>{activeSection.summary}</p>
                </div>
                <div className="rulebook-jump-list" aria-label="이 장의 항목">
                  {activeSection.entries.map(entry => <button type="button" key={entry.id} onClick={() => setFocusEntry({ id: entry.id })}>{entry.title}<ArrowRight size={13} aria-hidden="true" /></button>)}
                </div>
                <div className="rulebook-entries">
                  {activeSection.entries.map(entry => <EntryCard key={entry.id} entry={entry} mapId={mapId} />)}
                </div>
                <div className="rulebook-prev-next">
                  {RULEBOOK_SECTIONS.indexOf(activeSection) > 0 && (
                    <button type="button" onClick={() => selectChapter(RULEBOOK_SECTIONS[RULEBOOK_SECTIONS.indexOf(activeSection) - 1].id)}>이전 장</button>
                  )}
                  {RULEBOOK_SECTIONS.indexOf(activeSection) < RULEBOOK_SECTIONS.length - 1 && (
                    <button type="button" className="rulebook-next" onClick={() => selectChapter(RULEBOOK_SECTIONS[RULEBOOK_SECTIONS.indexOf(activeSection) + 1].id)}>다음 장 <ArrowRight size={17} /></button>
                  )}
                </div>
              </section>
            )}
          </div>
        </div>
        <footer className="rulebook-footer"><span>게임이 일시 정지되었습니다.</span><button onClick={onClose} type="button">게임으로 돌아가기 <ArrowRight size={15} /></button></footer>
      </section>
    </div>
  );
}
