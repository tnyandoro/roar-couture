import { useState } from 'react'
import { ArrowDown, ArrowRight, Instagram, Menu, X } from 'lucide-react'
import roarLogo from './assets/roar-logo.jpg'
import redBlueSet from './assets/Rednblue_set.jpeg'
import whiteBrownSet from './assets/Whitenbrown_set.jpeg'
import whiteSet from './assets/Whiteset.jpeg'
import africanDesign from './assets/africandesign.jpeg'
import blackSet from './assets/blackset.jpeg'
import blackBrownSet from './assets/blaknbrownset.jpeg'
import blackDress from './assets/blnkidress.jpeg'
import blueSet from './assets/blueset.jpeg'
import brownBlackSet from './assets/brownnblackset.jpeg'
import brownWhiteSet from './assets/brownnwhiteset.jpeg'
import brownSet from './assets/brownset.jpeg'
import goldSet from './assets/goldset.jpeg'
import greenSet from './assets/greenset.jpeg'
import whiteBlueDress from './assets/whitenbluedress.jpeg'

const instagramUrl = 'https://www.instagram.com/roar.couture.official/'

const collectionLooks = [
  redBlueSet,
  whiteBrownSet,
  whiteSet,
  africanDesign,
  blackSet,
  blackBrownSet,
  blackDress,
  blueSet,
  brownBlackSet,
  brownWhiteSet,
  brownSet,
  goldSet,
  greenSet,
  whiteBlueDress,
]

function App() {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = () => setMenuOpen(false)

  return (
    <main>
      <div className="announcement">A new expression of style is coming. <a href={instagramUrl} target="_blank" rel="noreferrer">Follow our journey <ArrowRight size={12} /></a></div>

      <header className="site-header">
        <div className="header-main">
          <button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close menu' : 'Open menu'}>{menuOpen ? <X /> : <Menu />}</button>
          <a className="brand-logo" href="#home" aria-label="ROAR COUTURE home"><img src={roarLogo} alt="ROAR COUTURE" /></a>
          <a className="header-social" href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Visit Instagram"><Instagram size={18} /></a>
        </div>
        <nav className={menuOpen ? 'nav nav-open' : 'nav'} aria-label="Main navigation">
          <a href="#story" onClick={closeMenu}>The story</a>
          <a href="#collection" onClick={closeMenu}>Collection</a>
          <a href="#contact" onClick={closeMenu}>Contact</a>
        </nav>
      </header>

      <section className="hero" id="home">
        <div className="hero-image" role="img" aria-label="ROAR COUTURE collection look" style={{ backgroundImage: `url(${redBlueSet})` }} />
        <div className="hero-shade" />
        <div className="hero-copy">
          <p className="eyebrow light">CONFIDENCE, IN EVERY THREAD</p>
          <h1>Wear your<br /><em>presence.</em></h1>
          <p className="hero-description">Style is more than what you wear.<br />It is the energy you bring into the room.</p>
          <a className="hero-link" href="#collection">DISCOVER ROAR <ArrowRight size={16} /></a>
        </div>
        <div className="hero-index"><span>01</span><span className="index-line" /><span>14</span></div>
        <a className="scroll-cue" href="#story"><span>SCROLL TO EXPLORE</span><ArrowDown size={14} /></a>
      </section>

      <section className="intro section-wrap" id="story">
        <div className="intro-label"><span className="eyebrow">THE ROAR COUTURE POINT OF VIEW</span><span className="small-rule" /></div>
        <div className="intro-copy">
          <h2>Quietly bold.<br /><em>Unmistakably you.</em></h2>
          <p>We believe great style begins with how you feel. ROAR COUTURE is a space for personal expression, confident choices and pieces that let your presence speak first.</p>
          <a className="text-link" href={instagramUrl} target="_blank" rel="noreferrer">GET TO KNOW US <ArrowRight size={15} /></a>
        </div>
      </section>

      <section className="collection" id="collection">
        <div className="collection-heading">
          <div><p className="eyebrow">THE ROAR COUTURE EDIT</p><h2>Find your<br /><em>own expression.</em></h2></div>
          <p className="collection-note">A first look at the pieces in our collection.<br />Follow us for product details and launch updates.</p>
        </div>
        <div className="look-grid">
          {collectionLooks.map((look, index) => (
            <figure className="look-card" key={look}>
              <img src={look} alt={`ROAR COUTURE collection look ${index + 1}`} loading={index < 4 ? 'eager' : 'lazy'} />
              <figcaption><span>ROAR COUTURE</span><span>{String(index + 1).padStart(2, '0')}</span></figcaption>
            </figure>
          ))}
        </div>
        <p className="collection-footnote">THE FIRST COLLECTION · MORE DETAILS COMING SOON</p>
      </section>

      <section className="closing" id="contact" style={{ backgroundImage: `linear-gradient(rgba(26,24,21,.72), rgba(26,24,21,.8)), url(${africanDesign})` }}>
        <p className="eyebrow light">YOUR STYLE. YOUR STORY.</p>
        <h2>Make your<br /><em>presence felt.</em></h2>
        <a className="closing-link" href={instagramUrl} target="_blank" rel="noreferrer"><Instagram size={17} /> CONNECT WITH ROAR COUTURE</a>
      </section>

      <footer className="footer">
        <a className="wordmark footer-mark" href="#home">ROAR<span> COUTURE</span><i>.</i></a>
        <span>© {new Date().getFullYear()} ROAR COUTURE. ALL RIGHTS RESERVED.</span>
        <a href={instagramUrl} target="_blank" rel="noreferrer">INSTAGRAM <ArrowRight size={12} /></a>
      </footer>
    </main>
  )
}

export default App
