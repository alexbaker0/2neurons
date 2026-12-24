# Two neurons ride a bicycle

A browser demo of Matthew Cook's paper *It Takes Two Neurons To Ride a Bicycle*.
Plain HTML and JavaScript, no libraries, no build step: open `index.html`.

On the page you can:

- **Ride**: watch the two neurons follow a figure eight, a slalom or the letters "2N", set goals, draw routes, shove the bike, or try steering it yourself
- **Trial & error**: watch 32 bikes at a time learn the weights from zero by crashing
- **Watch & copy**: watch each synapse learn from a teacher by the delta rule

## The network

```
neuron 1:  wanted lean  = 0.25 · tanh( w1 · heading error / 0.25 )
neuron 2:  handlebar torque = w2 · wanted lean + w3 · lean + w4 · lean rate     (clipped at 40 N·m)
```

The paper's equations are `γd = σ(c1(θd − θ))` and `τ = c2(γd − γ) − c3 γ̇`, so
`w = [c1, c2, −c2, −c3]`. The hand-set values here are `[0.8, 30, −30, −20]`.
Lean is positive to the left, torque positive clockwise, as in the paper.

Pedalling is a separate cruise control. It is not part of the network.

## Review of the paper

**The good idea.** You can't steer a bicycle straight at a heading: to turn left you
first push the bars right, so the bike tips left. Splitting the job into "how far
should I lean?" and "what push gets me that lean?" handles this with no physics
model in the controller, and every weight has a plain meaning.

**What to keep in mind.**

- "Neurons" is generous. Neuron 2 is linear, and the pair is a cascade of two
  classic feedback controllers.
- The paper gives no values for the constants, the bicycle or the speed, so its
  figures can't be reproduced exactly.
- The evidence is one handwriting-like path. There are no success rates,
  disturbance tests or speed ranges.
- **Nothing is learned.** A person rode the simulator, described what they did, and
  the author wrote the network. Learning is listed as future work (section 7).
- The comparison with reinforcement learning is uneven: most of the hard work is
  in the structure a human supplied.
- A small slip: section 5 says neuron 2 takes its own output as an input, but the
  equations don't use it.

## How the neurons learn here (not in the paper)

**Trial and error** (cross-entropy method) learns `c1, c2, c3` from zero. Each
generation 32 bikes ride the same 18 s course with different random values; the
best 7 set where the next 32 are drawn from. The score rewards staying up and
facing the asked direction. Over 10 random seeds, 20 generations (640 rides) gave
a bike that passed a test with unpractised turns 8 times. The other 2 fell in the
test. Some seeds stall on riding straight; restart if the score stays flat.
Practice is at 4.5 m/s only, and learned weights often fall at much lower speeds.

**Watch and copy** (delta rule) learns all four weights separately while the
hand-set network rides: `Δw = rate × (teacher − mine) × input`. Random handlebar
bumps give it varied situations to learn from. It matches the teacher within
about 20 simulated seconds, and finds `w3 = −w2` unaided. It needs a teacher who
can already ride.

## The bicycle

Four rigid bodies (two wheels, frame with a rider fixed to it, front fork) on
knife-edge wheels that cannot skid, with the full nonlinear equations built by
Kane's method (`bike.js`). The paper's bicycle is riderless and its dimensions
are not published, so this uses the benchmark of Meijaard, Papadopoulos, Ruina &
Schwab (2007).

`node test.js` checks the model against that benchmark: weave speed 4.292 m/s,
capsize speed 6.024 m/s, eigenvalues at 5 m/s, and energy conservation.

## Files

| file | contents |
|---|---|
| `bike.js` | bicycle physics |
| `brain.js` | the two neurons and both learning methods |
| `app.js`, `index.html` | drawing and controls |
| `test.js` | benchmark checks |
