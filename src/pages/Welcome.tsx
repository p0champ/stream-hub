import { Crest } from '../components/Crest'
import { enter } from '../lib/store'

export default function Welcome() {
  return (
    <div className="welcome" role="dialog" aria-label="Welcome">
      <div className="lockup">
        <div style={{ color: '#ece5d6', ['--crest-bg' as string]: '#0e1a25' }}>
          <Crest size={150} />
        </div>
        <div className="word">DON'T TRY</div>
      </div>
      <button className="enter" onClick={enter}>
        ENTER
      </button>
    </div>
  )
}
