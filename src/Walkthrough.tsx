import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-react'
import english from './walkthrough.mp4'
import englishParts from './walkthrough.json'
import chinese from './walkthrough.zh-CN.mp4'
import chineseParts from './walkthrough.zh-CN.json'
import { clamp } from './dateSpans'
import { locale, tr } from './language'
import { displayKey, isWindows } from './shortcuts'
import { Modal } from './ui'
import './walkthrough.css'

/** It was filmed once in each language. */
const tour = () => locale() === 'zh-CN' ? { video: chinese, ...chineseParts } : { video: english, ...englishParts }
export const duration = () => {
  const seconds = Math.round(tour().length)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/** A short film of everything Fold does. The bar under it has a part for each section, to go straight there. */
export function Walkthrough({ close }: { close: () => void }) {
  const { video, length, sections } = tour()
  const film = useRef<HTMLVideoElement>(null)
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [quiet, setQuiet] = useState(false)
  const go = (time: number) => {
    const player = film.current!
    // The audio can extend slightly past the final storyboard frame.
    const end = Number.isFinite(player.duration) ? player.duration : length
    player.currentTime = clamp(time, 0, end)
    setAt(player.currentTime)
  }
  const play = () => {
    const player = film.current!
    if (player.ended) go(0)
    // Pausing immediately can interrupt the pending play request.
    void player.play().catch(() => {})
  }
  const toggle = () => film.current!.paused ? play() : film.current!.pause()
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const step = { ArrowLeft: -5, ArrowRight: 5 }[e.key]
      if (step) go(film.current!.currentTime + step)
      else if (e.key === ' ') toggle()
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  return (
    <Modal title={tr('Walkthrough')} close={close} className="walkthrough">
      <video
        ref={film}
        src={video}
        autoPlay
        muted={quiet}
        onClick={toggle}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
      />
      <button className="icon close" title={tr('Close') + '  Esc'} aria-label={tr('Close walkthrough')} onClick={close}><X size={16} /></button>
      <div className="chapters">
        <button className="icon" aria-label={tr(playing ? 'Pause' : 'Play')} title={tr(playing ? 'Pause' : 'Play') + '  ' + displayKey('Space')} onClick={toggle}>
          {playing ? <Pause size={17} fill="currentColor" strokeWidth={0} /> : <Play size={17} fill="currentColor" strokeWidth={0} />}
        </button>
        {sections.map((s, i) => {
          const end = sections[i + 1]?.at ?? length
          return (
            <button
              key={s.name}
              className="chapter"
              aria-current={at >= s.at && (at < end || i === sections.length - 1) ? 'step' : undefined}
              style={{ '--seen': clamp((at - s.at) / (end - s.at), 0, 1) } as CSSProperties}
              onClick={() => {
                go(s.at)
                play()
              }}
            >
              {s.name}
            </button>
          )
        })}
        <button className="icon" aria-label={tr(quiet ? 'Sound on' : 'Sound off')} title={tr(quiet ? 'Sound on' : 'Sound off')} onClick={() => setQuiet(!quiet)}>
          {quiet ? <VolumeX size={17} /> : <Volume2 size={17} />}
        </button>
      </div>
      {isWindows && <p className="walkthrough-keys">{tr('Use Ctrl on Windows wherever the video shows ⌘.')}</p>}
    </Modal>
  )
}
