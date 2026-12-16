// SAMPLE writing tasks (original). Task 1 draws its chart from `chart` (bar or line); a real test can use `image` instead.
App.addTest({
  id: 'writing-sample-devices',
  skill: 'writing',
  task: 1,
  title: 'Household devices, 2005–2025',
  source: 'Sample task (original)',
  minutes: 20,
  prompt: 'The chart below shows the percentage of households in one country that owned four types of device in 2005, 2015 and 2025.\n\nSummarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.',
  chart: {
    type: 'bar', title: 'Households owning each device (%)', unit: '%',
    categories: ['Desktop computer', 'Laptop', 'Tablet', 'Smart speaker'],
    series: [
      { name: '2005', values: [62, 24, 0, 0] },
      { name: '2015', values: [48, 61, 37, 3] },
      { name: '2025', values: [21, 78, 55, 46] }
    ]
  },
  model: "The bar chart compares the proportion of households in one country that owned a desktop computer, a laptop, a tablet and a smart speaker in 2005, 2015 and 2025.\n\nOverall, desktop computers became much less common over the twenty years, while ownership of the three portable or newer devices rose steadily. By 2025, laptops were by far the most widely owned device.\n\nIn 2005, desktop computers were found in 62% of homes, more than twice the figure for laptops (24%), and tablets and smart speakers were not yet owned at all. Ten years later, the position had reversed: laptop ownership had jumped to 61%, overtaking desktops, which fell to 48%. Tablets had also appeared in over a third of households (37%), although smart speakers were still rare at just 3%.\n\nBy 2025, only around one in five homes (21%) still had a desktop computer. In contrast, laptops reached 78%, and tablets rose to 55%. The most dramatic growth was in smart speakers, which climbed from almost nothing to 46%, nearly matching tablets.",
  phrases: ['Overall, … became much less common, while …', 'By far the most widely owned …', 'more than twice the figure for …', 'the position had reversed', 'overtaking …, which fell to …', 'The most dramatic growth was in …', 'climbed from almost nothing to …']
});

App.addTest({
  id: 'writing-sample-parks',
  skill: 'writing',
  task: 2,
  title: 'Parks or housing?',
  source: 'Sample task (original)',
  minutes: 40,
  prompt: 'Some people believe that cities should create more parks and green spaces, even if this means there is less land available for housing.\n\nTo what extent do you agree or disagree?\n\nGive reasons for your answer and include any relevant examples from your own knowledge or experience.\n\nWrite at least 250 words.',
  model: "As cities grow, the question of how to use limited land becomes more urgent. Some argue that green spaces should be expanded even at the cost of new homes. While I accept that housing shortages are a serious problem, I largely agree that parks deserve priority, because their benefits are shared by everyone and are almost impossible to recreate once the land has been built on.\n\nThe main argument for creating more green space is its effect on public health. Parks give city residents, especially those without gardens, a free place to exercise, play and relax. Research has repeatedly linked access to nature with lower stress levels and better mental health, and in dense cities such as London, a short walk to a park can be the only contact many people have with the natural world. Green spaces also cool urban areas during heatwaves and absorb rainwater, reducing the risk of flooding.\n\nOpponents rightly point out that a lack of affordable housing pushes up rents and forces families to live far from their workplaces. However, I would argue that the answer is not to sacrifice parks but to use existing land more efficiently. Disused industrial sites, empty offices and car parks can all be converted into homes, and well-designed medium-rise buildings can house more people on the same area without destroying open space.\n\nIn conclusion, although cities urgently need more homes, I believe green spaces should be protected and expanded, since they improve the health and quality of life of every resident. Housing needs can and should be met in other ways, through smarter use of land that has already been developed.",
  phrases: ['While I accept that …, I largely agree that …', 'The main argument for … is …', 'Research has repeatedly linked … with …', 'Opponents rightly point out that …', 'However, I would argue that the answer is not to … but to …', 'In conclusion, although …, I believe …']
});
