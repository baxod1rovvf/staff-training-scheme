// SAMPLE speaking parts (original). Part 1 and 3: a list of questions. Part 2: a cue card (1 minute to prepare, up to 2 to talk).
App.addTest({
  id: 'speaking-sample-hometown',
  skill: 'speaking',
  part: 1,
  title: 'Your home town',
  source: 'Sample (original)',
  questions: [
    'Where is your home town?',
    'What do you like most about it?',
    'Has your home town changed much since you were a child?',
    'Would you like to live there in the future? Why or why not?'
  ],
  seconds: 45,
  sample: "I'm from Samarkand, which is in the centre of Uzbekistan. What I like most about it is the atmosphere in the old town — you can walk past buildings that are hundreds of years old on your way to buy bread, which I think is quite special. It's changed a lot since I was a child, actually. There are far more cafés and new apartment blocks now, and the roads are much busier. I'd definitely like to live there later in life, mainly because my family is there, although I'd probably want to spend a few years in a bigger city first.",
  phrases: ['What I like most about it is …', "It's changed a lot since I was a child, actually.", 'mainly because …', "although I'd probably want to …", 'I think that is quite special.']
});

App.addTest({
  id: 'speaking-sample-skill',
  skill: 'speaking',
  part: 2,
  title: 'A difficult skill',
  source: 'Sample (original)',
  cueCard: {
    topic: 'Describe a skill you learned that you found difficult at first.',
    points: ['what the skill was', 'when and how you learned it', 'why it was difficult at first', 'and explain how you feel about this skill now.']
  },
  prepSeconds: 60,
  seconds: 120,
  questions: ['Describe a skill you learned that you found difficult at first.', 'Do you still use this skill today?'],
  sample: "I'd like to talk about learning to swim, which I only did when I was about sixteen. Most of my friends had learned as small children, so I was quite embarrassed about it. In the end, I signed up for lessons at a sports centre near my school, three evenings a week over one summer.\n\nThe hardest part at first was simply trusting the water. Every time I tried to float, I panicked and stood up, and I kept swallowing water when I tried to breathe. My instructor was very patient, though. She made me practise breathing out under water again and again until it felt natural, and only then did we move on to proper strokes.\n\nAfter about six weeks, something just clicked, and I swam a full length of the pool without stopping. I still remember how proud I felt.\n\nThese days I swim about twice a week, and it's actually my favourite way to relax. Looking back, I'm glad it was difficult, because it taught me that being a slow learner at the start doesn't mean you can't become good at something.",
  phrases: ["I'd like to talk about …", 'The hardest part at first was …', 'something just clicked', 'I still remember how proud I felt.', 'Looking back, I\'m glad …, because …']
});

App.addTest({
  id: 'speaking-sample-learning',
  skill: 'speaking',
  part: 3,
  title: 'Learning new skills',
  source: 'Sample (original)',
  questions: [
    'What skills do you think young people should learn at school?',
    'Is it better to learn a skill from a teacher or by yourself, for example from online videos?',
    'Why do some adults find it hard to learn new things?',
    'Do you think the skills people need for work will change in the future?'
  ],
  seconds: 90,
  sample: "I'd say schools should put much more emphasis on practical skills, such as managing money and communicating clearly, alongside academic subjects. A lot of young people leave school knowing how to solve equations but not how to plan a budget, and that seems like a real gap.\n\nAs for teachers versus online videos, I think it depends on the skill. For something like coding, videos are incredibly useful because you can pause and repeat them. But for skills where you need feedback, like playing an instrument, a teacher can spot mistakes you wouldn't notice yourself.",
  phrases: ["I'd say … should put much more emphasis on …", 'that seems like a real gap', 'As for …, I think it depends on …', 'For something like …, … are incredibly useful because …', "a teacher can spot mistakes you wouldn't notice yourself"]
});
