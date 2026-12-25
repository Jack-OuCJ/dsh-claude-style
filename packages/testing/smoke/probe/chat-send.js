/**
 * The chat-send case: a submission lifts a stand-in off the composer card, hides
 * the real row while it flies and puts everything back when it lands, and the
 * animation choice that leaves the row visible.
 */
(function () {
  var probe = window.__dshSmokeProbe
  var sleep = probe.sleep
  var r = probe.report

  probe.step(async function () {
    await probe.onlyFor(['chat-send'], async function () {
      var sendInput = document.getElementById('editor')
      var sendFlow = document.createElement('div')
      sendFlow.setAttribute('data-chat-flow', '')
      sendFlow.id = 'sendFlow'
      sendFlow.style.cssText = 'display:block;min-height:120px'
      // Right above the composer card, so both ends of the flight are on one screen.
      var sendCard = document.querySelector('[data-composer-card]')
      if (sendCard !== null && sendCard.parentElement !== null) sendCard.parentElement.insertBefore(sendFlow, sendCard)
      else document.body.insertBefore(sendFlow, document.body.firstChild)
      // The inline form paints the scroll box, while auxiliary figures sit on
      // the canvas below it inside the same transparent card frame.
      var sendDraft = sendInput?.closest('[data-input-scroll]')
      if (sendCard === null || sendDraft == null) throw new Error('The send fixture needs a composer card and draft scroller')
      var footerFigure = document.createElement('div')
      footerFigure.textContent = 'Footer figure 0%'
      sendCard.style.backgroundColor = 'transparent'
      sendDraft.style.backgroundColor = 'white'
      sendCard.appendChild(footerFigure)
      r.send = { inputFound: sendInput !== null }
      // The reader presses Enter in the draft: that is where the origin is taken.
      if (sendInput !== null) sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await sleep(60)
      // The host mounts the echo bubble the moment the submission goes through.
      var sendEcho = document.createElement('div')
      sendEcho.setAttribute('data-submission-echo', '')
      sendEcho.innerHTML = '<div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px;font-size:15px;line-height:24px">hello world</div>'
      sendFlow.appendChild(sendEcho)
      await sleep(90)
      var sendGhost = document.querySelector('[data-dsh-claude-send-ghost]')
      r.send.flying = {
        ghost: sendGhost !== null,
        clone: sendGhost !== null && sendGhost.querySelector('[data-composer-card]') !== null,
        hidden: sendEcho.hasAttribute('data-dsh-claude-send-flight'),
        visibility: getComputedStyle(sendEcho).visibility,
        animations: sendGhost === null ? 0 : sendGhost.getAnimations({ subtree: true }).length,
      }
      if (sendGhost !== null) {
        var copiedFigure = [...sendGhost.querySelectorAll('div')].find(function (node) { return node.textContent === footerFigure.textContent })
        r.send.flying.footerClipped = copiedFigure === undefined
        for (var clip = copiedFigure?.parentElement; clip != null && clip !== sendGhost; clip = clip.parentElement) {
          if (getComputedStyle(clip).overflowY !== 'clip') continue
          r.send.flying.footerClipped = copiedFigure.getBoundingClientRect().top >= clip.getBoundingClientRect().bottom
          break
        }
        // Move the destination without replacing the row. The correction is a
        // separate compositor animation; it starts at the last painted offset.
        var oldTop = sendEcho.getBoundingClientRect().top
        sendEcho.style.position = 'relative'
        sendEcho.style.top = '-48px'
        var delta = sendEcho.getBoundingClientRect().top - oldTop
        var seenCorrection = await probe.until(function () {
          return {
            offset: new DOMMatrixReadOnly(sendGhost.style.transform || undefined).m42,
            frames: sendGhost.getAnimations().map(function (animation) {
              return animation.effect.getKeyframes().filter(function (frame) { return frame.transform !== undefined })
                .map(function (frame) { return new DOMMatrixReadOnly(frame.transform).m42 })
            }).find(function (frames) { return frames.length === 2 }) ?? null,
          }
        }, function (reads) { return reads[reads.length - 1].offset === delta || !sendGhost.isConnected }, 'the flight to follow the moved row')
        r.send.correction = { delta: delta, reading: seenCorrection[seenCorrection.length - 1] }
        // A second discrete pin (column motion disabled) must start at the
        // painted offset, even while the first correction is in progress.
        var adjusting = sendGhost.getAnimations()[0]
        if (adjusting) {
          adjusting.pause()
          adjusting.currentTime = Number(adjusting.effect.getTiming().duration) / 2
          var painted = new DOMMatrixReadOnly(getComputedStyle(sendGhost).transform).m42
          sendEcho.style.top = '-92px'
          var retargeted = await probe.until(function () {
            var effect = sendGhost.getAnimations()[0]?.effect
            return {
              offset: new DOMMatrixReadOnly(sendGhost.style.transform || undefined).m42,
              start: effect && new DOMMatrixReadOnly(effect.getKeyframes()[0].transform).m42,
            }
          }, function (reads) { return reads.at(-1).offset !== delta || !sendGhost.isConnected }, 'the flight to absorb the next pin')
          r.send.nextPin = { painted, ...retargeted.at(-1) }
        }
      }
      // Each frame belongs to the stand-in or the host row. Typographic
      // differences remain visible even if both copies sit on the same box.
      var landingReadings = await probe.until(function () {
        return {
          ghost: sendGhost?.isConnected === true,
          hidden: sendEcho.hasAttribute('data-dsh-claude-send-flight'),
          visibility: getComputedStyle(sendEcho).visibility,
        }
      }, function (reads) { return !reads[reads.length - 1].ghost }, 'the stand-in to hand over to the host row')
      r.send.landed = {
        ...landingReadings[landingReadings.length - 1],
        overlap: landingReadings.some(function (reading) { return reading.ghost && reading.visibility !== 'hidden' }),
      }
      sendEcho.remove()

      // While the transcript glides from an earlier reading position, its
      // measured destination can be behind the composer. Let this target
      // stand there until the travel is complete, then move it into view.
      var originTop = sendCard.getBoundingClientRect().top
      sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      var coveredEcho = sendEcho.cloneNode(true)
      coveredEcho.style.top = '0'
      sendFlow.appendChild(coveredEcho)
      // The tail pin is followed by a compositor offset after take-off (D118).
      // Move the row once the original trajectory is already in flight.
      var coveredGhost = null
      await probe.until(function () {
        coveredGhost = document.querySelector('[data-dsh-claude-send-ghost]')
        return coveredGhost !== null
      }, function (reads) { return reads.at(-1) }, 'the second flight to take off')
      var fieldBox = sendDraft.getBoundingClientRect()
      coveredEcho.style.top = fieldBox.bottom + fieldBox.height - coveredEcho.getBoundingClientRect().top + 'px'
      var coveredReading = await probe.until(function () {
        var mover = coveredGhost?.firstElementChild
        var shell = mover?.children[1]
        return {
          finished: mover?.getAnimations().some(function (motion) { return motion.playState === 'finished' }),
          aboveField: shell?.getBoundingClientRect().bottom <= sendDraft.getBoundingClientRect().top + 1,
          belowOrigin: shell?.getBoundingClientRect().top > originTop + 1,
          belowField: coveredEcho.getBoundingClientRect().top > sendDraft.getBoundingClientRect().bottom,
          hidden: getComputedStyle(coveredEcho).visibility === 'hidden',
        }
      }, function (reads) { return reads[reads.length - 1].finished === true }, 'the covered target flight to finish travelling')
      // Keep the destination covered past the 500ms correction ceiling. The
      // longer handover window must protect the words until the row returns.
      var travelEnd = performance.now()
      var holding = await probe.until(function () {
        return coveredGhost.isConnected && getComputedStyle(coveredEcho).visibility === 'hidden'
      }, function (reads) { return !reads.at(-1) || performance.now() - travelEnd > 500 }, 'the covered handover window')
      r.send.covered = {
        ...coveredReading.at(-1),
        hidden: holding.every(Boolean),
        dipped: coveredReading.some(function (reading) { return reading.belowOrigin }),
      }
      coveredEcho.style.top = '0'
      await probe.until(function () {
        return !coveredGhost.isConnected && getComputedStyle(coveredEcho).visibility === 'visible'
      }, function (reads) { return reads[reads.length - 1] === true }, 'the uncovered row to take over from the flight')
      coveredEcho.remove()
      // The plate (send-morph.ts's shell). The shape carries the destination
      // bubble's own fill from the first frame: a fill of its own that has to be
      // grown out to meet the shape shows the page through the shape until it
      // gets there, which reads as the bubble turning pale and then blue.
      if (sendInput !== null) sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await sleep(50)
      var plateEcho = document.createElement('div')
      plateEcho.setAttribute('data-submission-echo', '')
      plateEcho.innerHTML = '<div id="plateBubble" style="width:220px;height:44px;background:rgba(0, 0, 0, 0.08);border-radius:18px;padding:8px 12px;font-size:15px;line-height:24px">plate</div>'
      sendFlow.appendChild(plateEcho)
      await sleep(16)
      var plateBox = document.getElementById('plateBubble').getBoundingClientRect()
      // What the screen paints for that fill: a translucent token composited over
      // the canvas once (send-snapshot.ts's chatSendOpaque). The stand-in has to
      // carry this, not the token itself — a translucent plate composites again
      // over the row it lands on.
      var plateParts = /rgba?\(([^)]+)\)/.exec(getComputedStyle(document.getElementById('plateBubble')).backgroundColor)
      var plateNumbers = plateParts[1].split(',').map(Number)
      var plateAlpha = plateNumbers[3] === undefined ? 1 : plateNumbers[3]
      var canvasParts = /rgba?\(([^)]+)\)/.exec(getComputedStyle(document.body).backgroundColor)
      var canvasNumbers = canvasParts[1].split(',').map(Number)
      var plateMix = function (index) {
        return Math.round((plateNumbers[index] * plateAlpha) + (canvasNumbers[index] * (1 - plateAlpha)))
      }
      var plateFill = 'rgb(' + plateMix(0) + ', ' + plateMix(1) + ', ' + plateMix(2) + ')'
      var plateFrames = 0
      var plateWrong = 0
      var plateLight = 0
      var plateStarted = Date.now()
      while (Date.now() - plateStarted < 400) {
        await sleep(16)
        var plateGhost = document.querySelector('[data-dsh-claude-send-ghost]')
        if (plateGhost === null) continue
        var plateNodes = plateGhost.querySelectorAll('div')
        var plateShell = null
        Array.prototype.forEach.call(plateNodes, function (node) {
          if (plateShell === null && getComputedStyle(node).overflow === 'hidden') plateShell = node
        })
        if (plateShell === null) continue
        plateFrames += 1
        if (getComputedStyle(plateShell).backgroundColor !== plateFill) plateWrong += 1
        // Anything light painting inside the destination is the card's surface
        // left over the bubble.
        Array.prototype.forEach.call(plateNodes, function (node) {
          var style = getComputedStyle(node)
          if (style.backgroundColor === plateFill || Number(style.opacity) <= 0.05) return
          var match = /rgb\((\d+), (\d+), (\d+)\)/.exec(style.backgroundColor)
          if (match === null) return
          if (!(Number(match[1]) > 235 && Number(match[2]) > 235 && Number(match[3]) > 235)) return
          var box = node.getBoundingClientRect()
          if (box.width < 4 || box.height < 4) return
          if (box.left >= plateBox.right || box.right <= plateBox.left || box.top >= plateBox.bottom || box.bottom <= plateBox.top) return
          plateLight += 1
        })
      }
      r.send.plate = { frames: plateFrames, wrong: plateWrong, light: plateLight }
      plateEcho.remove()
      // The host can remove the echo before the real row mounts. Keep the
      // stand-in visible through that gap, then hand over once the row returns.
      await sleep(1500)
      if (sendInput !== null) sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await sleep(50)
      var holdEcho = document.createElement('div')
      holdEcho.setAttribute('data-submission-echo', '')
      holdEcho.innerHTML = '<div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px">held</div>'
      sendFlow.appendChild(holdEcho)
      await sleep(16)
      holdEcho.remove()
      await sleep(1500)
      var holdGhost = document.querySelector('[data-dsh-claude-send-ghost]')
      r.send.hold = { ghost: holdGhost !== null, opacity: holdGhost === null ? 0 : Number(getComputedStyle(holdGhost).opacity) }
      var holdRow = document.createElement('div')
      holdRow.setAttribute('data-chat-flow-kind', 'user')
      holdRow.innerHTML = '<div><div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px">held</div></div>'
      sendFlow.appendChild(holdRow)
      // The hand-over lands on the row's own pass; a loaded runner takes it
      // later than a fixed pause, so wait for the stand-in to go, bounded.
      var handedSelector = '[data-dsh-claude-send-ghost]'
      var handedGhost = document.querySelector(handedSelector)
      for (var handedWait = 0; handedWait < 1500 && handedGhost !== null; handedWait += 50) {
        await sleep(50)
        handedGhost = document.querySelector(handedSelector)
      }
      r.send.handed = {
        ghost: handedGhost !== null,
        hidden: holdRow.hasAttribute('data-dsh-claude-send-flight'),
        visibility: getComputedStyle(holdRow).visibility,
      }
      holdRow.remove()
      await sleep(200)
      // The animation choice: with "reduced" in force the origin is not even
      // measured, so no stand-in goes up and the echo stays visible (D40 — the
      // resolved choice, read at each submission).
      window.__pushForm({ motion: 'reduced' })
      await sleep(150)
      if (sendInput !== null) sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await sleep(60)
      var reducedEcho = document.createElement('div')
      reducedEcho.setAttribute('data-submission-echo', '')
      reducedEcho.innerHTML = '<div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px">hello again</div>'
      sendFlow.appendChild(reducedEcho)
      await sleep(120)
      r.send.reduced = {
        ghost: document.querySelector('[data-dsh-claude-send-ghost]') !== null,
        hidden: reducedEcho.hasAttribute('data-dsh-claude-send-flight'),
        visibility: getComputedStyle(reducedEcho).visibility,
      }
      reducedEcho.remove()
      window.__pushForm({ motion: 'system' })
      await sleep(150)
      // The other answer to the same question (constants.ts MESSAGE_ENTER_MODES,
      // send-grow.ts): the echo grows where it lands, then passes its motion to the row.
      window.__pushForm({ messageEnter: 'grow' })
      await sleep(150)
      if (sendInput !== null) sendInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      await sleep(60)
      var growEcho = document.createElement('div')
      growEcho.setAttribute('data-submission-echo', '')
      growEcho.innerHTML = '<div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px"></div>'
      sendFlow.appendChild(growEcho)
      await probe.until(() => growEcho.getAnimations()[0]?.startTime != null && growEcho.getBoundingClientRect().width > 0,
        frames => frames.at(-1), 'the growing echo to enter')
      var echoStart = growEcho.getAnimations()[0].startTime
      var echoVisible = growEcho.checkVisibility({ visibilityProperty: true })
      // The host swaps the echo for the real row a level down, which is the one
      // the growth is played on.
      var growRow = document.createElement('div')
      growRow.setAttribute('data-chat-flow-kind', 'user')
      growRow.innerHTML = '<div style="width:220px;height:44px;background:rgb(240,240,240);border-radius:18px;padding:8px 12px">grown here</div>'
      sendFlow.appendChild(growRow)
      growEcho.remove()
      await probe.until(() => growRow.getAnimations()[0]?.startTime === echoStart && growRow.getBoundingClientRect().width > 0,
        frames => frames.at(-1), 'the real bubble to inherit the echo’s animation clock')
      var growStyle = getComputedStyle(growRow)
      var grow = {
        echoVisible,
        sameStart: echoStart != null && growRow.getAnimations()[0]?.startTime === echoStart,
        ghost: document.querySelector('[data-dsh-claude-send-ghost]') !== null,
        marked: growRow.hasAttribute('data-dsh-claude-message-enter'),
        animation: growStyle.animationName,
        duration: growStyle.animationDuration,
        visibility: growStyle.visibility,
      }
      // How the growth moves: with the animation playing the box is smaller, and
      // the corner it grows about is the one that does not move. The comparison
      // is between the box now and the box the animation has taken it from — a
      // transform moves what getBoundingClientRect() answers, so the second read
      // is taken with the animation off.
      var growEarly = growRow.getBoundingClientRect()
      growRow.style.animation = 'none'
      var growFull = growRow.getBoundingClientRect()
      grow.grownLeft = growEarly.left - growFull.left
      grow.grownTop = growEarly.top - growFull.top
      grow.grownRight = growFull.right - growEarly.right
      grow.grownBottom = growFull.bottom - growEarly.bottom
      r.send.grow = grow
      growRow.remove()
      window.__pushForm({ messageEnter: 'flight' })
      await sleep(150)
      footerFigure.remove()
      sendFlow.remove()
    })
  })
})()
