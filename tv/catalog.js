// Mock-up catalog. Each row: [row title, kind, [[title, subtitle, Wikipedia page for the poster], ...]]
// get-posters.py reads this file and saves each poster to img/posters/.
window.CATALOG = {
  home: [
    ['Trending now', 'Movie', [
      ['Spider-Man: Into the Spider-Verse', '2018', 'Spider-Man: Into the Spider-Verse'], ['A Minecraft Movie', '2025', 'A Minecraft Movie'],
      ['Wicked', '2024', 'Wicked (2024 film)'], ['Dune: Part Two', '2024', 'Dune: Part Two'], ['The Wild Robot', '2024', 'The Wild Robot'],
      ['Inside Out 2', '2024', 'Inside Out 2'], ['Top Gun: Maverick', '2022', 'Top Gun: Maverick'], ['Moana 2', '2024', 'Moana 2']]],
    ['Spider-Man', 'Movie', [
      ['Spider-Man', '2002', 'Spider-Man (2002 film)'], ['Spider-Man 2', '2004', 'Spider-Man 2'], ['Spider-Man 3', '2007', 'Spider-Man 3'],
      ['The Amazing Spider-Man', '2012', 'The Amazing Spider-Man (film)'], ['Spider-Man: Homecoming', '2017', 'Spider-Man: Homecoming'],
      ['Spider-Man: Far From Home', '2019', 'Spider-Man: Far From Home'], ['Spider-Man: No Way Home', '2021', 'Spider-Man: No Way Home'],
      ['Spider-Man: Across the Spider-Verse', '2023', 'Spider-Man: Across the Spider-Verse']]],
    ['The Hunger Games', 'Movie', [
      ['The Hunger Games', '2012', 'The Hunger Games (film)'], ['Catching Fire', '2013', 'The Hunger Games: Catching Fire'],
      ['Mockingjay – Part 1', '2014', 'The Hunger Games: Mockingjay – Part 1'], ['Mockingjay – Part 2', '2015', 'The Hunger Games: Mockingjay – Part 2'],
      ['The Ballad of Songbirds & Snakes', '2023', 'The Hunger Games: The Ballad of Songbirds & Snakes']]],
    ['Popular shows', 'Show', [
      ['Stranger Things', '4 seasons', 'Stranger Things season 1'], ['Squid Game', '3 seasons', 'Squid Game season 1'], ['The Last of Us', '2 seasons', 'The Last of Us season 1'],
      ['The Bear', '4 seasons', 'The Bear season 1'], ['The Mandalorian', '3 seasons', 'The Mandalorian season 1'], ['Cobra Kai', '6 seasons', 'Cobra Kai season 1'],
      ['Breaking Bad', '5 seasons', 'Breaking Bad season 1'], ['Better Call Saul', '6 seasons', 'Better Call Saul season 1']]],
    ['Animated movies', 'Movie', [
      ['The Super Mario Bros. Movie', '2023', 'The Super Mario Bros. Movie'], ['Puss in Boots: The Last Wish', '2022', 'Puss in Boots: The Last Wish'],
      ['Kung Fu Panda 4', '2024', 'Kung Fu Panda 4'], ['Despicable Me 4', '2024', 'Despicable Me 4'], ['Shrek', '2001', 'Shrek'], ['Shrek 2', '2004', 'Shrek 2'],
      ['Toy Story', '1995', 'Toy Story'], ['Ratatouille', '2007', 'Ratatouille (film)'], ['The Lego Movie', '2014', 'The Lego Movie']]],
    ['Cartoons', 'Show', [
      ['Avatar: The Last Airbender', '3 seasons', 'Avatar: The Last Airbender season 1'], ['Gravity Falls', '2 seasons', 'Gravity Falls season 1'],
      ['SpongeBob SquarePants', '15 seasons', 'SpongeBob SquarePants season 1'], ['Adventure Time', '10 seasons', 'Adventure Time season 1'],
      ['Regular Show', '8 seasons', 'Regular Show season 1'], ['Phineas and Ferb', '5 seasons', 'Phineas and Ferb season 1'],
      ['Invincible', '3 seasons', 'Invincible season 1'], ['Bluey', '3 seasons', 'Bluey season 1']]],
    ['Sci-fi and adventure', 'Movie', [
      ['Interstellar', '2014', 'Interstellar (film)'], ['Dune', '2021', 'Dune (2021 film)'], ['Inception', '2010', 'Inception'],
      ['The Martian', '2015', 'The Martian (film)'], ['Avatar: The Way of Water', '2022', 'Avatar: The Way of Water'],
      ['Jurassic Park', '1993', 'Jurassic Park (film)'], ['Back to the Future', '1985', 'Back to the Future']]],
    ['Comedy', 'Movie', [
      ['Jumanji: Welcome to the Jungle', '2017', 'Jumanji: Welcome to the Jungle'], ['Free Guy', '2021', 'Free Guy'],
      ['Home Alone', '1990', 'Home Alone'], ["Ferris Bueller's Day Off", '1986', "Ferris Bueller's Day Off"]]],
    ['Comedy shows', 'Show', [
      ['The Office', '9 seasons', 'The Office (American season 1)'], ['Brooklyn Nine-Nine', '8 seasons', 'Brooklyn Nine-Nine season 1'],
      ['Abbott Elementary', '4 seasons', 'Abbott Elementary season 1'], ['Modern Family', '11 seasons', 'Modern Family season 1']]]
  ],
  anime: [
    ['Popular anime', 'Anime', [
      ['Demon Slayer', '4 seasons', 'Demon Slayer: Kimetsu no Yaiba'], ['Jujutsu Kaisen', '2 seasons', 'Jujutsu Kaisen'], ['One Piece', '1100+ episodes', 'One Piece'],
      ['Frieren', '2 seasons', 'Frieren'], ['Solo Leveling', '2 seasons', 'Solo Leveling'], ['Dandadan', '2 seasons', 'Dandadan']]],
    ['Action', 'Anime', [
      ['Attack on Titan', '4 seasons', 'Attack on Titan'], ['Chainsaw Man', '1 season', 'Chainsaw Man'], ['My Hero Academia', '7 seasons', 'My Hero Academia'],
      ['One-Punch Man', '3 seasons', 'One-Punch Man'], ['Bleach', '2 parts', 'Bleach (manga)'], ['Hunter x Hunter', '148 episodes', 'Hunter × Hunter']]],
    ['Comedy and sports', 'Anime', [
      ['Spy x Family', '3 seasons', 'Spy x Family'], ['Haikyu!!', '4 seasons', 'Haikyu!!'], ['Blue Lock', '2 seasons', 'Blue Lock'], ['Mob Psycho 100', '3 seasons', 'Mob Psycho 100']]],
    ['Classics', 'Anime', [
      ['Naruto', '220 episodes', 'Naruto'], ['Death Note', '37 episodes', 'Death Note'], ['Fullmetal Alchemist: Brotherhood', '64 episodes', 'Fullmetal Alchemist']]]
  ]
};
