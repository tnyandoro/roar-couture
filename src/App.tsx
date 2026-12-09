import { useState } from 'react'
import { ArrowDown, ArrowRight, Instagram, Menu, X } from 'lucide-react'
import roarLogo from './assets/roar-logo.jpg'

const instagramUrl = 'https://www.instagram.com/roar.couture.official/'

function App() {
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  return (
    <main>
      <div className="announcement">A new expression of style is coming. <a href={instagramUrl} target="_blank" rel="noreferrer">Follow our journey <ArrowRight size={12} /></a></div>

      <header className="site-header">
        <div className="header-main">
          <button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label={menuOpen ? 'Close menu' : 'Open menu'}>{menuOpen ? <X /> : <Menu />}</button>
          <a className="brand-logo" href="#home" aria-label="ROAR COUTURE home"><img src={roarLogo} alt="" /></a>
          <a className="header-social" href={instagramUrl} target="_blank" rel="noreferrer" aria-label="Visit Instagram"><Instagram size={18} /></a>
        </div>
        <nav className={menuOpen ? 'nav nav-open' : 'nav'} aria-label="Main navigation">
          <a href="#story" onClick={closeMenu}>The story</a>
          <a href="#collection" onClick={closeMenu}>Collection</a>
          <a href="#contact" onClick={closeMenu}>Contact</a>
        </nav>
      </header>

      <section className="hero" id="home">
        <div className="hero-image" role="img" aria-label="Editorial fashion portrait" />
        <div className="hero-shade" />
        <div className="hero-copy">
          <p className="eyebrow light">CONFIDENCE, IN EVERY THREAD</p>
          <h1>Wear your<br /><em>presence.</em></h1>
          <p className="hero-description">Style is more than what you wear.<br />It is the energy you bring into the room.</p>
          <a className="hero-link" href="#collection">DISCOVER ROAR <ArrowRight size={16} /></a>
        </div>
        <div className="hero-index"><span>01</span><span className="index-line" /><span>03</span></div>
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
          <div><p className="eyebrow">THE EDIT</p><h2>Made to make<br /><em>an entrance.</em></h2></div>
          <p className="collection-note">A considered collection is on its way.<br />Follow us for first looks and launch updates.</p>
        </div>
        <div className="collection-visual">
          <div className="collection-photo" role="img" aria-label="Minimal fashion editorial detail" />
          <div className="coming-soon"><span className="eyebrow">THE FIRST COLLECTION</span><strong>Coming soon<span>.</span></strong><a href={instagramUrl} target="_blank" rel="noreferrer">BE FIRST TO KNOW <ArrowRight size={14} /></a></div>
        </div>
      </section>

      <section className="closing" id="contact">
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
