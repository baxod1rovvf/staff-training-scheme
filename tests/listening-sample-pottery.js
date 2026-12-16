// SAMPLE listening Part 1 (original). It has no recording, so the site reads the transcript aloud with the computer's voices.
// A real test adds `audio: 'tests/audio/<file>.mp3'` (or a web link) and the transcript is only shown after you finish.
App.addTest({
  id: 'listening-sample-pottery',
  skill: 'listening',
  part: 1,
  title: 'Booking an evening class',
  source: 'Sample part (original, computer voice)',
  minutes: 8,
  audio: '',
  voices: { Receptionist: 'female', Caller: 'male' },
  paragraphs: [
    { speaker: 'Receptionist', text: 'Good morning, Hillside Community Centre. How can I help?' },
    { speaker: 'Caller', text: "Hi, I'm calling about the evening classes. I saw a leaflet about a pottery course for beginners." },
    { speaker: 'Receptionist', text: "Yes, that's one of our most popular courses. Would you like to book a place?" },
    { speaker: 'Caller', text: 'I think so, but could you tell me a bit more about it first?' },
    { speaker: 'Receptionist', text: "Of course. Let me just take your details so I can check availability. What's your name?" },
    { speaker: 'Caller', text: 'Sam Kendall.' },
    { speaker: 'Receptionist', text: 'Is that K-E-N-D-A-L-L?' },
    { speaker: 'Caller', text: 'Yes, with two Ls at the end.' },
    { speaker: 'Receptionist', text: "Great. Now, we run the beginners' course twice a week. The Tuesday group is completely full, I'm afraid, but there are still a few places on Thursday." },
    { speaker: 'Caller', text: "Thursday is fine, actually. That's better for me." },
    { speaker: 'Receptionist', text: 'Lovely. The class starts at seven and finishes at nine.' },
    { speaker: 'Caller', text: 'Oh, I thought the leaflet said half past six.' },
    { speaker: 'Receptionist', text: "It used to, but we moved it later because a lot of people couldn't get here straight from work." },
    { speaker: 'Caller', text: 'That makes sense. And how long does the course last?' },
    { speaker: 'Receptionist', text: "It's ten weeks altogether. Some people then go on to the intermediate course, which is another eight weeks." },
    { speaker: 'Caller', text: "OK. And what's the cost?" },
    { speaker: 'Receptionist', text: "The full price is ninety-five pounds, but that's gone down to eighty-five this term, and that includes all the clay and the paints." },
    { speaker: 'Caller', text: "That's very reasonable. Do I need to bring anything?" },
    { speaker: 'Receptionist', text: "Just an old shirt to wear over your clothes, because it can get quite messy. We provide aprons for the children's classes but not the adult ones. Oh, and bring a towel too." },
    { speaker: 'Caller', text: 'Right. Where exactly is the class?' },
    { speaker: 'Receptionist', text: "It's in the Garden Room, which is on the ground floor at the back of the building. Not the Main Hall, people often go there by mistake." },
    { speaker: 'Caller', text: 'And is there parking?' },
    { speaker: 'Receptionist', text: "Yes, there's a car park next to the building. It's two pounds an hour during the day, but it's free after six p.m., so you won't need to pay." },
    { speaker: 'Caller', text: 'Perfect. Are there any discounts? My sister might want to come too.' },
    { speaker: 'Receptionist', text: "We don't do group discounts, unfortunately, but there's ten percent off for students and for anyone over sixty-five." },
    { speaker: 'Caller', text: "Well, she's a student, so I'll tell her." },
    { speaker: 'Receptionist', text: 'Good. Finally, could I have your postcode so I can send you a confirmation letter?' },
    { speaker: 'Caller', text: "Sure, it's BS7 4QT." },
    { speaker: 'Receptionist', text: "BS7 4QT. Thank you. You're all booked." }
  ],
  groups: [
    {
      type: 'gap', kind: 'Form completion',
      title: 'Hillside Community Centre — course booking form',
      instructions: 'Complete the form below. Write ONE WORD AND/OR A NUMBER for each answer.',
      wordLimit: 2,
      questions: [
        { n: 1, text: 'Name: Sam ___', answer: 'Kendall', evidence: 'Is that K-E-N-D-A-L-L?' },
        { n: 2, text: 'Day of the class: ___', answer: 'Thursday', evidence: 'there are still a few places on Thursday' },
        { n: 3, text: 'Class starts at: ___ p.m.', answer: '7|7.00|7:00|seven', evidence: 'The class starts at seven and finishes at nine.' },
        { n: 4, text: 'Length of the course: ___ weeks', answer: '10|ten', evidence: "It's ten weeks altogether." },
        { n: 5, text: 'Cost: £ ___ (including materials)', answer: '85|eighty-five|eighty five', evidence: "that's gone down to eighty-five this term" },
        { n: 6, text: 'Bring: an old ___ and a towel', answer: 'shirt', evidence: 'Just an old shirt to wear over your clothes' },
        { n: 7, text: 'Room: the ___ Room (ground floor)', answer: 'Garden', evidence: "It's in the Garden Room" },
        { n: 8, text: 'Parking: free after ___ p.m.', answer: '6|six|6.00|6:00', evidence: "it's free after six p.m." },
        { n: 9, text: 'Discount of 10% for ___ and people over 65', answer: 'students|student', evidence: "there's ten percent off for students" },
        { n: 10, text: 'Postcode: ___', answer: 'BS7 4QT|BS74QT', evidence: "Sure, it's BS7 4QT." }
      ]
    }
  ],
  synonyms: [
    { n: 4, q: 'length of the course', p: 'how long does the course last' },
    { n: 5, q: 'cost', p: 'price' },
    { n: 5, q: 'including materials', p: 'includes all the clay and the paints' },
    { n: 8, q: 'free', p: "won't need to pay" },
    { n: 9, q: 'discount of 10%', p: 'ten percent off' }
  ]
});
