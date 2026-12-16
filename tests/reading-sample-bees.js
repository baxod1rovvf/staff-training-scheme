// SAMPLE reading passage (original, written for this site) — shows how a test file looks.
// Every question has `evidence`: the exact words in the passage that give the answer (they get highlighted after you finish).
// `synonyms`: question word (q) ↔ passage word (p) — used for the synonym table and the quiz.
App.addTest({
  id: 'reading-sample-bees',
  skill: 'reading',
  title: 'Bees on the rooftops',
  source: 'Sample passage (original)',
  minutes: 20,
  paragraphs: [
    { label: 'A', text: "In the past fifteen years, beehives have appeared on the roofs of hotels, offices and apartment blocks in cities from London to Tokyo. What began as a hobby for a small number of enthusiasts has become something close to a fashion, with some companies paying professional beekeepers to look after hives so that they can sell 'local honey' in their staff canteens. Supporters argue that city hives help to reverse the decline of bees, while critics warn that the trend may be doing more harm than good." },
    { label: 'B', text: "At first sight, cities seem an unlikely home for bees. Yet urban areas often offer a surprisingly rich diet. Parks, private gardens, railway embankments and even cracks in pavements support a wide variety of flowering plants, and because gardeners choose species that bloom at different times, food is available for much of the year. In the countryside, by contrast, large farms frequently grow a single crop that flowers for only a few weeks, leaving bees with little to eat for the rest of the season. Cities are also usually a few degrees warmer than the surrounding land, which allows colonies to stay active for longer." },
    { label: 'C', text: "Pesticides are another factor. Many of the chemicals used on farms are known to affect the ability of bees to find their way back to the hive. Although some city councils still spray parks and roadsides, the quantities involved are generally far smaller than in agricultural areas. A study of honey collected in Paris found lower levels of pesticide residues than in honey from nearby farmland, although the researchers noted that the city samples contained more traces of metals from traffic." },
    { label: 'D', text: "However, the honeybee is only one of around 20,000 species of bee in the world, and it is not the one most in need of protection. Wild bees, such as bumblebees and the many solitary species that nest in the ground or in hollow stems, are responsible for a large share of pollination, and many of their populations are falling sharply. Honeybees, on the other hand, are managed by humans in much the same way as farm animals, and their numbers worldwide have actually risen over the past half century. Keeping more of them, one ecologist has pointed out, is like trying to save wild birds by keeping chickens." },
    { label: 'E', text: "In fact, there is growing evidence that too many hives can put wild bees at risk. A single colony may contain 50,000 workers, all collecting nectar and pollen from the same flowers that wild species depend on. In London, the number of registered hives roughly doubled in a decade, and one survey suggested that in some central districts there were now more colonies than the local flowers could support. Honeybees can also pass on diseases to wild species when they visit the same plants." },
    { label: 'F', text: "None of this means that city beekeeping should be banned. Experts instead recommend that new hives should only be set up where there is clear evidence of enough food, and that companies wishing to help pollinators should spend their money on planting rather than on hives. Replacing neat lawns with wildflowers, leaving areas of bare soil for ground-nesting bees and providing 'bee hotels' made of hollow canes are all simple, inexpensive measures. As one conservation group puts it, the best thing most people can do for bees is not to keep them, but to feed them." }
  ],
  groups: [
    {
      type: 'tfng',
      instructions: 'Do the following statements agree with the information given in the passage? Choose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, NOT GIVEN if there is no information on this.',
      questions: [
        { n: 1, text: 'Some businesses employ experts to manage beehives for them.', answer: 'TRUE',
          evidence: 'with some companies paying professional beekeepers to look after hives' },
        { n: 2, text: 'City gardeners usually choose plants that are attractive to bees.', answer: 'NOT GIVEN',
          evidence: 'because gardeners choose species that bloom at different times, food is available for much of the year' },
        { n: 3, text: 'Higher temperatures in cities mean that bee colonies can remain active for a longer period.', answer: 'TRUE',
          evidence: 'Cities are also usually a few degrees warmer than the surrounding land, which allows colonies to stay active for longer.' },
        { n: 4, text: 'Honey from Paris contained more pesticide than honey from farms nearby.', answer: 'FALSE',
          evidence: 'A study of honey collected in Paris found lower levels of pesticide residues than in honey from nearby farmland' },
        { n: 5, text: 'The global population of honeybees has fallen in the last fifty years.', answer: 'FALSE',
          evidence: 'their numbers worldwide have actually risen over the past half century' }
      ]
    },
    {
      type: 'gap', kind: 'Sentence completion',
      instructions: 'Complete the sentences below. Choose NO MORE THAN TWO WORDS from the passage for each answer.',
      wordLimit: 2,
      questions: [
        { n: 6, text: 'On large farms, bees may have little food because only one ___ is grown.', answer: 'crop',
          evidence: 'large farms frequently grow a single crop that flowers for only a few weeks' },
        { n: 7, text: 'Honey from the city of Paris had more traces of ___ that come from traffic.', answer: 'metals',
          evidence: 'the city samples contained more traces of metals from traffic' },
        { n: 8, text: 'Many solitary bees make their nests in the ground or in ___.', answer: '(hollow) stems',
          evidence: 'the many solitary species that nest in the ground or in hollow stems' },
        { n: 9, text: 'One ecologist compared keeping more honeybees to protecting wild birds by keeping ___.', answer: 'chickens',
          evidence: 'is like trying to save wild birds by keeping chickens' }
      ]
    },
    {
      type: 'match', kind: 'Matching information',
      instructions: 'Which paragraph contains the following information? Choose the correct letter, A–F. You may use any letter more than once.',
      options: [{ k: 'A', t: 'Paragraph A' }, { k: 'B', t: 'Paragraph B' }, { k: 'C', t: 'Paragraph C' }, { k: 'D', t: 'Paragraph D' }, { k: 'E', t: 'Paragraph E' }, { k: 'F', t: 'Paragraph F' }],
      questions: [
        { n: 10, text: 'a comparison between how honeybees and farm animals are looked after', answer: 'D',
          evidence: 'Honeybees, on the other hand, are managed by humans in much the same way as farm animals' },
        { n: 11, text: 'a reference to the risk of illness spreading between species', answer: 'E',
          evidence: 'Honeybees can also pass on diseases to wild species when they visit the same plants.' },
        { n: 12, text: 'some low-cost ways of helping bees', answer: 'F',
          evidence: 'are all simple, inexpensive measures' },
        { n: 13, text: 'an example of how quickly beekeeping has grown in one city', answer: 'E',
          evidence: 'In London, the number of registered hives roughly doubled in a decade' }
      ]
    }
  ],
  synonyms: [
    { n: 1, q: 'businesses', p: 'companies' },
    { n: 1, q: 'employ experts', p: 'paying professional beekeepers' },
    { n: 1, q: 'manage', p: 'look after' },
    { n: 2, q: 'plants', p: 'species' },
    { n: 3, q: 'higher temperatures', p: 'a few degrees warmer' },
    { n: 3, q: 'remain', p: 'stay' },
    { n: 4, q: 'farms nearby', p: 'nearby farmland' },
    { n: 5, q: 'global population', p: 'numbers worldwide' },
    { n: 5, q: 'fifty years', p: 'half century' },
    { n: 6, q: 'only one', p: 'a single' },
    { n: 9, q: 'protecting', p: 'save' },
    { n: 10, q: 'looked after', p: 'managed' },
    { n: 11, q: 'illness', p: 'diseases' },
    { n: 11, q: 'spreading', p: 'pass on' },
    { n: 12, q: 'low-cost', p: 'inexpensive' },
    { n: 12, q: 'ways', p: 'measures' },
    { n: 13, q: 'grown', p: 'doubled' }
  ]
});
