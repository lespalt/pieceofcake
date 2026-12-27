// Looks up ingredient names, grocery aisles and substitutions in English, French and German.

// Each row gives the English, Canadian French and German shopping terms.
// "/" separates singular and plural. "|" adds spellings or aliases.
// Swaps are ideas for the cook to choose from, not quantity conversions.
const catalogue = {
  Produce: [
    ['apple/apples', 'pomme/pommes', 'Apfel/Äpfel', 'pear'],
    ['pear/pears', 'poire/poires', 'Birne/Birnen', 'apple'],
    ['banana/bananas', 'banane/bananes', 'Banane/Bananen'],
    ['avocado/avocados', 'avocat/avocats', 'Avocado/Avocados'],
    ['orange/oranges', 'orange/oranges', 'Orange/Orangen'],
    ['lemon/lemons', 'citron/citrons', 'Zitrone/Zitronen', 'lime'],
    ['lime/limes', 'lime/limes|citron vert/citrons verts', 'Limette/Limetten', 'lemon'],
    ['grapefruit/grapefruits', 'pamplemousse/pamplemousses', 'Grapefruit/Grapefruits'],
    ['grape/grapes', 'raisin frais/raisins frais|raisin de table/raisins de table', 'Weintraube/Weintrauben|Traube/Trauben'],
    ['peach/peaches', 'pêche/pêches', 'Pfirsich/Pfirsiche'],
    ['cherry/cherries', 'cerise/cerises', 'Kirsche/Kirschen'],
    ['strawberry/strawberries', 'fraise/fraises', 'Erdbeere/Erdbeeren', 'raspberry'],
    ['raspberry/raspberries', 'framboise/framboises', 'Himbeere/Himbeeren', 'strawberry'],
    ['blueberry/blueberries', 'bleuet/bleuets|myrtille/myrtilles', 'Heidelbeere/Heidelbeeren|Blaubeere/Blaubeeren'],
    ['blackberry/blackberries', 'mûre/mûres', 'Brombeere/Brombeeren'],
    ['pineapple/pineapples', 'ananas', 'Ananas'],
    ['mango/mangoes|mango/mangos', 'mangue/mangues', 'Mango/Mangos'],
    ['watermelon/watermelons', 'melon d’eau/melons d’eau|pastèque/pastèques', 'Wassermelone/Wassermelonen'],
    ['potato/potatoes', 'pomme de terre/pommes de terre|patate/patates', 'Kartoffel/Kartoffeln', 'sweet potato'],
    ['sweet potato/sweet potatoes', 'patate douce/patates douces', 'Süßkartoffel/Süßkartoffeln', 'butternut squash'],
    ['butternut squash', 'courge musquée/courges musquées|courge Butternut/courges Butternut', 'Butternutkürbis', 'sweet potato'],
    ['pumpkin/pumpkins', 'citrouille/citrouilles|potiron/potirons', 'Kürbis/Kürbisse', 'butternut squash'],
    ['carrot/carrots', 'carotte/carottes', 'Karotte/Karotten|Möhre/Möhren', 'parsnip'],
    ['parsnip/parsnips', 'panais', 'Pastinake/Pastinaken', 'carrot'],
    ['beet/beets|beetroot', 'betterave/betteraves', 'Rote Bete/Rote Beten|Rote Beete'],
    ['tomato/tomatoes', 'tomate/tomates', 'Tomate/Tomaten', 'cherry tomato'],
    ['cherry tomato/cherry tomatoes', 'tomate cerise/tomates cerises|tomate cerise/tomates cerise', 'Kirschtomate/Kirschtomaten|Cherrytomate/Cherrytomaten', 'tomato'],
    ['cucumber/cucumbers', 'concombre/concombres', 'Gurke/Gurken|Salatgurke/Salatgurken'],
    ['bell pepper/bell peppers|sweet pepper/sweet peppers|capsicum', 'poivron/poivrons', 'Paprika/Paprikaschoten|Paprikaschote'],
    ['red bell pepper/red bell peppers|red pepper/red peppers', 'poivron rouge/poivrons rouges', 'rote Paprika/rote Paprikaschoten', 'yellow bell pepper'],
    ['yellow bell pepper/yellow bell peppers|yellow pepper/yellow peppers', 'poivron jaune/poivrons jaunes', 'gelbe Paprika/gelbe Paprikaschoten', 'red bell pepper'],
    ['green bell pepper/green bell peppers|green pepper/green peppers', 'poivron vert/poivrons verts', 'grüne Paprika/grüne Paprikaschoten', 'red bell pepper'],
    ['chili pepper/chili peppers|chilli pepper/chilli peppers', 'piment fort/piments forts|piment/piments', 'Chilischote/Chilischoten', 'jalapeño'],
    ['jalapeño/jalapeños', 'piment jalapeño/piments jalapeños|jalapeño/jalapeños', 'Jalapeño/Jalapeños', 'chili pepper'],
    ['zucchini/zucchinis|courgette/courgettes', 'courgette/courgettes', 'Zucchini', 'eggplant'],
    ['eggplant/eggplants|aubergine/aubergines', 'aubergine/aubergines', 'Aubergine/Auberginen', 'zucchini'],
    ['mushroom/mushrooms', 'champignon/champignons', 'Pilz/Pilze', 'button mushroom'],
    ['button mushroom/button mushrooms', 'champignon blanc/champignons blancs|champignon de Paris/champignons de Paris', 'Champignon/Champignons', 'mushroom'],
    ['onion/onions', 'oignon/oignons|ognon/ognons', 'Zwiebel/Zwiebeln', 'shallot,red onion'],
    ['red onion/red onions', 'oignon rouge/oignons rouges', 'rote Zwiebel/rote Zwiebeln', 'onion,shallot'],
    ['green onion/green onions|scallion/scallions|spring onion/spring onions', 'oignon vert/oignons verts|échalote verte/échalotes vertes|ciboule/ciboules', 'Frühlingszwiebel/Frühlingszwiebeln|Lauchzwiebel/Lauchzwiebeln', 'chives,shallot'],
    ['shallot/shallots', 'échalote française/échalotes françaises|échalote/échalotes', 'Schalotte/Schalotten', 'onion,green onion'],
    ['leek/leeks', 'poireau/poireaux', 'Lauch|Porree', 'green onion'],
    ['garlic', 'ail', 'Knoblauch'],
    ['garlic clove/garlic cloves|clove of garlic/cloves of garlic|clove garlic/cloves garlic', 'gousse d’ail/gousses d’ail', 'Knoblauchzehe/Knoblauchzehen'],
    ['ginger|ginger root', 'gingembre|racine de gingembre', 'Ingwer'],
    ['celery', 'céleri|céleri branche', 'Stangensellerie|Staudensellerie'],
    ['celery root|celeriac', 'céleri-rave/céleris-raves', 'Knollensellerie'],
    ['fennel', 'fenouil/fenouils', 'Fenchel'],
    ['asparagus', 'asperges|asperge', 'Spargel'],
    ['broccoli', 'brocoli/brocolis', 'Brokkoli', 'cauliflower'],
    ['cauliflower', 'chou-fleur/choux-fleurs', 'Blumenkohl', 'broccoli'],
    ['cabbage', 'chou/choux|chou vert/choux verts', 'Kohl|Weißkohl'],
    ['red cabbage', 'chou rouge/choux rouges', 'Rotkohl|Blaukraut'],
    ['Brussels sprouts', 'choux de Bruxelles|chou de Bruxelles', 'Rosenkohl'],
    ['lettuce', 'laitue/laitues', 'Blattsalat|Kopfsalat'],
    ['romaine lettuce|romaine', 'laitue romaine/laitues romaines', 'Römersalat|Romanasalat'],
    ['arugula|rocket', 'roquette', 'Rucola|Rauke', 'spinach'],
    ['spinach', 'épinards|épinard', 'Spinat', 'Swiss chard,kale'],
    ['Swiss chard|chard', 'bette à carde|blette/blettes', 'Mangold', 'spinach'],
    ['kale', 'chou frisé|chou kale', 'Grünkohl', 'spinach,Swiss chard'],
    ['green bean/green beans|string bean/string beans', 'haricot vert/haricots verts', 'grüne Bohne/grüne Bohnen'],
    ['pea/peas', 'pois vert/pois verts|petit pois/petits pois', 'Erbse/Erbsen'],
    ['corn|sweet corn', 'maïs|blé d’Inde|maïs sucré', 'Mais'],
    ['cilantro|fresh coriander|coriander leaves|coriander', 'coriandre|coriandre fraîche|feuilles de coriandre', 'Koriander|Koriandergrün|frischer Koriander', 'parsley,basil'],
    ['parsley|flat leaf parsley', 'persil|persil plat', 'Petersilie|glatte Petersilie', 'chives,cilantro'],
    ['basil', 'basilic', 'Basilikum', 'parsley'],
    ['mint', 'menthe', 'Minze'],
    ['dill', 'aneth', 'Dill', 'parsley'],
    ['chives', 'ciboulette', 'Schnittlauch', 'green onion'],
  ],
  Bakery: [
    ['cake/cakes', 'gâteau/gâteaux', 'Kuchen'],
    ['lemon cake/lemon cakes', 'gâteau au citron/gâteaux au citron', 'Zitronenkuchen'],
    ['chocolate cake/chocolate cakes', 'gâteau au chocolat/gâteaux au chocolat', 'Schokoladenkuchen|Schokokuchen'],
    ['bread', 'pain/pains', 'Brot'],
    ['whole wheat bread|whole grain bread', 'pain de blé entier/pains de blé entier|pain complet', 'Vollkornbrot'],
    ['rye bread', 'pain de seigle/pains de seigle', 'Roggenbrot'],
    ['sourdough bread', 'pain au levain/pains au levain', 'Sauerteigbrot'],
    ['bread roll/bread rolls|bun/buns', 'petit pain/petits pains', 'Brötchen|Semmel/Semmeln'],
    ['bagel/bagels', 'bagel/bagels', 'Bagel'],
    ['baguette/baguettes', 'baguette/baguettes|pain baguette/pains baguettes', 'Baguette/Baguettes'],
    ['tortilla/tortillas', 'tortilla/tortillas', 'Tortilla/Tortillas'],
    ['pita bread|pita', 'pain pita/pains pitas|pita/pitas', 'Pitabrot'],
  ],
  'Meat & seafood': [
    ['chicken', 'poulet/poulets', 'Hähnchen|Huhn|Hühnerfleisch', 'turkey,tofu'],
    ['chicken breast/chicken breasts', 'poitrine de poulet/poitrines de poulet|blanc de poulet/blancs de poulet', 'Hähnchenbrust/Hähnchenbrüste|Hähnchenbrustfilet/Hähnchenbrustfilets', 'turkey breast,tofu'],
    ['chicken thigh/chicken thighs', 'haut de cuisse de poulet/hauts de cuisse de poulet|cuisse de poulet/cuisses de poulet', 'Hähnchenoberkeule/Hähnchenoberkeulen', 'chicken breast'],
    ['turkey', 'dinde/dindes|dindon/dindons', 'Pute|Putenfleisch', 'chicken'],
    ['turkey breast/turkey breasts', 'poitrine de dinde/poitrines de dinde|poitrine de dindon/poitrines de dindon', 'Putenbrust/Putenbrüste', 'chicken breast'],
    ['beef', 'bœuf', 'Rindfleisch|Rind'],
    ['steak/steaks', 'bifteck/biftecks|steak/steaks', 'Steak/Steaks'],
    ['ground beef|minced beef|beef mince', 'bœuf haché', 'Rinderhackfleisch|Rinderhack|Hackfleisch vom Rind', 'ground turkey,lentils'],
    ['ground turkey', 'dinde hachée|dindon haché', 'Putenhackfleisch|Putenhack', 'ground beef'],
    ['ground pork', 'porc haché', 'Schweinehackfleisch|Schweinehack'],
    ['ground meat|minced meat|mince', 'viande hachée', 'Hackfleisch|Hack'],
    ['pork', 'porc', 'Schweinefleisch|Schwein'],
    ['pork chop/pork chops', 'côtelette de porc/côtelettes de porc', 'Schweinekotelett/Schweinekoteletts'],
    ['lamb', 'agneau', 'Lammfleisch|Lamm'],
    ['bacon', 'bacon', 'Speck|Frühstücksspeck'],
    ['sausage/sausages', 'saucisse/saucisses', 'Wurst/Würste|Würstchen'],
    ['fish', 'poisson/poissons', 'Fisch'],
    ['salmon', 'saumon/saumons', 'Lachs', 'trout'],
    ['trout', 'truite/truites', 'Forelle', 'salmon'],
    ['cod', 'morue/morues|cabillaud', 'Kabeljau|Dorsch'],
    ['tuna', 'thon', 'Thunfisch'],
    ['shrimp|prawn/prawns', 'crevettes|crevette', 'Garnelen|Garnele|Shrimps'],
  ],
  'Dairy & eggs': [
    ['egg/eggs', 'œuf/œufs', 'Ei/Eier'],
    ['egg yolk/egg yolks|yolk/yolks', 'jaune d’œuf/jaunes d’œufs|jaune d’œuf/jaunes d’œuf', 'Eigelb/Eigelbe|Eidotter'],
    ['egg white/egg whites', 'blanc d’œuf/blancs d’œufs|blanc d’œuf/blancs d’œuf', 'Eiweiß|Eiklar'],
    ['milk', 'lait', 'Milch|Kuhmilch', 'oat milk,soy milk,almond milk'],
    ['whole milk', 'lait entier', 'Vollmilch', 'milk'],
    ['skim milk|skimmed milk', 'lait écrémé', 'Magermilch', 'milk'],
    ['buttermilk', 'babeurre|lait de beurre|lait ribot', 'Buttermilch', 'kefir'],
    ['kefir', 'kéfir', 'Kefir', 'buttermilk'],
    ['oat milk|oat drink', 'boisson d’avoine|lait d’avoine|boisson à l’avoine', 'Hafermilch|Haferdrink', 'soy milk,almond milk'],
    ['soy milk|soya milk|soy beverage', 'boisson de soya|lait de soya|lait de soja|boisson de soja', 'Sojamilch|Sojadrink', 'oat milk'],
    ['almond milk', 'boisson d’amande|lait d’amande|lait d’amandes|boisson aux amandes', 'Mandelmilch|Mandeldrink', 'oat milk,soy milk'],
    ['yogurt|yoghurt', 'yogourt|yaourt', 'Joghurt', 'Greek yogurt'],
    ['Greek yogurt|Greek yoghurt', 'yogourt grec|yaourt grec', 'griechischer Joghurt|Joghurt griechischer Art', 'sour cream,quark'],
    ['quark', 'fromage quark|quark', 'Quark|Speisequark', 'Greek yogurt,ricotta'],
    ['sour cream', 'crème sure|crème aigre', 'saure Sahne|Sauerrahm', 'Greek yogurt,crème fraîche,Schmand'],
    ['Schmand', 'crème sure allemande|Schmand', 'Schmand', 'sour cream,crème fraîche'],
    ['crème fraîche', 'crème fraîche', 'Crème fraîche', 'sour cream,Schmand'],
    ['cream', 'crème', 'Sahne|Rahm', 'whipping cream'],
    ['whipping cream|heavy cream|heavy whipping cream', 'crème à fouetter|crème fouettante|crème liquide entière', 'Schlagsahne|Schlagrahm'],
    ['butter', 'beurre', 'Butter', 'margarine'],
    ['unsalted butter', 'beurre non salé|beurre sans sel|beurre doux', 'ungesalzene Butter', 'butter'],
    ['salted butter', 'beurre salé', 'gesalzene Butter', 'butter'],
    ['margarine', 'margarine', 'Margarine', 'butter'],
    ['cheese', 'fromage/fromages', 'Käse'],
    ['cream cheese', 'fromage à la crème|fromage frais à tartiner', 'Frischkäse', 'mascarpone'],
    ['cottage cheese', 'fromage cottage|cottage', 'Hüttenkäse|körniger Frischkäse', 'ricotta'],
    ['ricotta', 'ricotta|fromage ricotta', 'Ricotta', 'cottage cheese'],
    ['mascarpone', 'mascarpone', 'Mascarpone', 'cream cheese'],
    ['goat cheese', 'fromage de chèvre', 'Ziegenkäse', 'feta'],
    ['feta|feta cheese', 'féta|fromage féta', 'Feta', 'goat cheese'],
    ['cheddar|cheddar cheese', 'cheddar|fromage cheddar', 'Cheddar', 'Gouda'],
    ['Gouda', 'gouda|fromage gouda', 'Gouda', 'cheddar'],
    ['mozzarella', 'mozzarella|fromage mozzarella', 'Mozzarella'],
    ['Parmesan|Parmesan cheese|Parmigiano Reggiano', 'parmesan|fromage parmesan', 'Parmesan', 'Grana Padano'],
    ['Grana Padano', 'Grana Padano', 'Grana Padano', 'Parmesan'],
  ],
  Deli: [
    ['ham', 'jambon', 'Schinken'],
    ['salami', 'salami', 'Salami'],
    ['smoked salmon', 'saumon fumé', 'Räucherlachs'],
    ['tofu', 'tofu', 'Tofu', 'tempeh'],
    ['tempeh', 'tempeh', 'Tempeh', 'tofu'],
    ['hummus', 'houmous|hummus|hoummos', 'Hummus'],
    ['pesto', 'pesto', 'Pesto'],
  ],
  Pantry: [
    ['rice', 'riz', 'Reis', 'quinoa'],
    ['brown rice', 'riz brun|riz complet', 'Vollkornreis|Naturreis', 'rice,quinoa'],
    ['quinoa', 'quinoa', 'Quinoa', 'rice,couscous'],
    ['couscous', 'couscous', 'Couscous', 'quinoa'],
    ['pasta|noodles', 'pâtes|pâtes alimentaires', 'Nudeln|Pasta'],
    ['spaghetti', 'spaghetti|spaghettis', 'Spaghetti'],
    ['rice noodles', 'nouilles de riz|vermicelles de riz', 'Reisnudeln'],
    ['egg noodles', 'nouilles aux œufs', 'Eiernudeln'],
    ['eggplant dip', 'trempette d’aubergine|trempette aux aubergines', 'Auberginendip'],
    ['oats|rolled oats|oatmeal', 'flocons d’avoine|avoine|gruau', 'Haferflocken'],
    ['breadcrumbs|bread crumbs', 'chapelure|chapelure de pain', 'Paniermehl|Semmelbrösel', 'panko'],
    ['panko|panko breadcrumbs', 'chapelure panko|panko', 'Panko', 'breadcrumbs'],
    ['lentils|lentil', 'lentilles|lentille', 'Linsen|Linse', 'chickpeas'],
    ['chickpeas|chickpea|garbanzo beans', 'pois chiches|pois chiche', 'Kichererbsen|Kichererbse', 'white beans,lentils'],
    ['beans|bean', 'haricots|haricot', 'Bohnen|Bohne'],
    ['black beans', 'haricots noirs|haricot noir', 'schwarze Bohnen', 'kidney beans'],
    ['white beans', 'haricots blancs|haricot blanc', 'weiße Bohnen', 'chickpeas'],
    ['butter beans|lima beans', 'haricots de Lima|haricot de Lima', 'Limabohnen', 'white beans'],
    ['kidney beans', 'haricots rouges|haricot rouge', 'Kidneybohnen', 'black beans'],
    ['canned tomatoes|tinned tomatoes', 'tomates en conserve|tomates en boîte', 'Dosentomaten|Tomaten aus der Dose'],
    ['diced tomatoes|chopped tomatoes', 'tomates en dés|tomates coupées en dés', 'stückige Tomaten|gehackte Tomaten'],
    ['tomato paste', 'pâte de tomates|pâte de tomate|concentré de tomates|concentré de tomate', 'Tomatenmark'],
    ['strained tomatoes|passata', 'coulis de tomates|coulis de tomate|tomates broyées et tamisées', 'passierte Tomaten|Passata'],
    ['tomato sauce', 'sauce tomate|sauce aux tomates', 'Tomatensauce|Tomatensoße'],
    ['coconut milk', 'lait de coco|lait de noix de coco', 'Kokosmilch'],
    ['coconut cream', 'crème de coco|crème de noix de coco', 'Kokoscreme'],
    ['canned corn|tinned corn', 'maïs en conserve|maïs en boîte', 'Dosenmais|Mais aus der Dose'],
    ['canned tuna', 'thon en conserve|thon en boîte', 'Dosenthunfisch|Thunfisch aus der Dose'],
    ['vegetable broth|vegetable stock|veggie broth', 'bouillon de légumes|bouillon de légume', 'Gemüsebrühe|Gemüsefond', 'chicken broth'],
    ['chicken broth|chicken stock', 'bouillon de poulet|bouillon de volaille', 'Hühnerbrühe|Hühnerfond', 'vegetable broth'],
    ['beef broth|beef stock', 'bouillon de bœuf', 'Rinderbrühe|Rinderfond', 'vegetable broth'],
    ['broth|stock', 'bouillon', 'Brühe|Fond', 'vegetable broth'],
    ['oil', 'huile', 'Öl|Speiseöl'],
    ['olive oil|EVOO', 'huile d’olive', 'Olivenöl', 'canola oil'],
    ['avocado oil', 'huile d’avocat', 'Avocadoöl', 'olive oil'],
    ['avocado or olive oil', 'huile d’avocat ou d’olive', 'Avocado- oder Olivenöl'],
    ['canola oil|rapeseed oil', 'huile de canola|huile de colza', 'Rapsöl', 'sunflower oil,vegetable oil'],
    ['sunflower oil', 'huile de tournesol', 'Sonnenblumenöl', 'canola oil'],
    ['vegetable oil', 'huile végétale', 'Pflanzenöl', 'canola oil,sunflower oil'],
    ['sesame oil', 'huile de sésame', 'Sesamöl'],
    ['coconut oil', 'huile de coco|huile de noix de coco', 'Kokosöl'],
    ['walnut oil', 'huile de noix|huile de noix de Grenoble', 'Walnussöl'],
    ['vinegar', 'vinaigre', 'Essig'],
    ['apple cider vinegar|cider vinegar', 'vinaigre de cidre|vinaigre de cidre de pomme|vinaigre de pomme', 'Apfelessig', 'white wine vinegar'],
    ['white wine vinegar', 'vinaigre de vin blanc', 'Weißweinessig', 'apple cider vinegar'],
    ['red wine vinegar', 'vinaigre de vin rouge', 'Rotweinessig', 'white wine vinegar'],
    ['balsamic vinegar', 'vinaigre balsamique', 'Balsamico|Balsamicoessig', 'red wine vinegar'],
    ['rice vinegar', 'vinaigre de riz', 'Reisessig'],
    ['soy sauce|soya sauce', 'sauce soya|sauce soja|sauce de soya|sauce de soja', 'Sojasauce|Sojasoße', 'tamari'],
    ['tamari', 'tamari|sauce tamari', 'Tamari', 'soy sauce'],
    ['fish sauce', 'sauce de poisson|sauce au poisson', 'Fischsauce|Fischsoße'],
    ['hot sauce', 'sauce piquante|sauce forte', 'scharfe Sauce|scharfe Soße'],
    ['mustard', 'moutarde', 'Senf'],
    ['Dijon mustard', 'moutarde de Dijon|moutarde Dijon', 'Dijonsenf', 'mustard'],
    ['mayonnaise|mayo', 'mayonnaise', 'Mayonnaise|Majo'],
    ['ketchup', 'ketchup', 'Ketchup'],
    ['apple sauce|applesauce', 'compote de pommes|compote de pomme', 'Apfelmus'],
    ['peanut butter', 'beurre d’arachide|beurre d’arachides|beurre de cacahuètes', 'Erdnussbutter', 'almond butter'],
    ['almond butter', 'beurre d’amande|beurre d’amandes', 'Mandelmus', 'peanut butter'],
    ['tahini', 'tahini|beurre de sésame', 'Tahin|Tahini|Sesammus'],
    ['maple syrup', 'sirop d’érable', 'Ahornsirup', 'honey,agave syrup'],
    ['honey', 'miel', 'Honig', 'maple syrup,agave syrup'],
    ['agave syrup|agave nectar', 'sirop d’agave|nectar d’agave', 'Agavendicksaft', 'maple syrup,honey'],
    ['jam', 'confiture', 'Konfitüre|Marmelade'],
    ['pickles', 'cornichons|cornichon', 'Gewürzgurken'],
    ['olives', 'olives|olive', 'Oliven'],
  ],
  Baking: [
    ['cake flour', 'farine à gâteau|farine à gâteaux|farine pour gâteaux', 'Kuchenmehl'],
    ['cake mix/cake mixes', 'mélange à gâteau/mélanges à gâteau|préparation pour gâteau/préparations pour gâteau', 'Kuchenbackmischung/Kuchenbackmischungen'],
    ['flour', 'farine', 'Mehl'],
    ['all-purpose flour|plain flour|AP flour|all purpose white flour|wheat flour', 'farine tout usage|farine de blé', 'Weizenmehl', 'spelt flour'],
    ['whole wheat flour|wholemeal flour', 'farine de blé entier|farine complète de blé|farine complète', 'Weizenvollkornmehl|Vollkornweizenmehl'],
    ['spelt flour', 'farine d’épeautre', 'Dinkelmehl'],
    ['rye flour', 'farine de seigle', 'Roggenmehl'],
    ['almond flour', 'farine d’amande|farine d’amandes', 'Mandelmehl'],
    ['rice flour', 'farine de riz', 'Reismehl'],
    ['cornmeal', 'semoule de maïs', 'Maisgrieß'],
    ['cornstarch|corn starch', 'fécule de maïs|amidon de maïs', 'Maisstärke', 'potato starch'],
    ['potato starch', 'fécule de pomme de terre|fécule de pommes de terre', 'Kartoffelstärke', 'cornstarch'],
    ['starch', 'fécule|amidon', 'Speisestärke', 'cornstarch,potato starch'],
    ['baking powder', 'poudre à pâte|levure chimique', 'Backpulver'],
    ['baking soda|bicarbonate of soda|sodium bicarbonate', 'bicarbonate de soude|bicarbonate de sodium|soda à pâte', 'Natron|Backnatron'],
    ['yeast', 'levure', 'Hefe'],
    ['dry yeast|active dry yeast', 'levure sèche|levure sèche active', 'Trockenhefe'],
    ['fresh yeast', 'levure fraîche', 'frische Hefe|Frischhefe'],
    ['sugar|granulated sugar|white sugar', 'sucre|sucre blanc|sucre granulé', 'Zucker|Haushaltszucker'],
    ['brown sugar', 'cassonade|sucre brun', 'brauner Zucker|braunen Zucker', 'sugar'],
    ['cane sugar', 'sucre de canne', 'Rohrzucker', 'sugar'],
    ["icing sugar|powdered sugar|confectioners sugar|confectioners' sugar", 'sucre à glacer|sucre glace', 'Puderzucker|Staubzucker'],
    ['vanilla sugar', 'sucre vanillé', 'Vanillezucker'],
    ['vanilla extract', 'extrait de vanille', 'Vanilleextrakt'],
    ['vanilla', 'vanille', 'Vanille'],
    ['cocoa powder|cocoa', 'poudre de cacao|cacao en poudre|cacao', 'Kakaopulver|Backkakao|Kakao'],
    ['chocolate chips', 'brisures de chocolat|pépites de chocolat', 'Schokotropfen|Schokoladentropfen'],
    ['dark chocolate', 'chocolat noir', 'Zartbitterschokolade'],
    ['milk chocolate', 'chocolat au lait', 'Vollmilchschokolade'],
    ['chocolate', 'chocolat', 'Schokolade'],
    ['almond/almonds', 'amande/amandes', 'Mandel/Mandeln', 'hazelnut'],
    ['hazelnut/hazelnuts', 'noisette/noisettes', 'Haselnuss/Haselnüsse', 'almond'],
    ['walnut/walnuts', 'noix de Grenoble|cerneaux de noix', 'Walnuss/Walnüsse', 'pecan'],
    ['pecan/pecans', 'pacane/pacanes|noix de pécan', 'Pekannuss/Pekannüsse', 'walnut'],
    ['cashew/cashews', 'noix de cajou', 'Cashewkern/Cashewkerne'],
    ['peanut/peanuts', 'arachide/arachides|cacahuète/cacahuètes', 'Erdnuss/Erdnüsse'],
    ['raisin/raisins', 'raisin sec/raisins secs', 'Rosine/Rosinen'],
    ['condensed milk', 'lait condensé|lait concentré', 'Kondensmilch'],
    ['sweetened condensed milk', 'lait condensé sucré|lait concentré sucré', 'gezuckerte Kondensmilch'],
  ],
  'Herbs & spices': [
    ['salt', 'sel', 'Salz'],
    ['kosher salt', 'sel casher|sel kasher', 'koscheres Salz|Koschersalz'],
    ['coarse kosher salt', 'gros sel casher|gros sel kasher', 'grobes koscheres Salz'],
    ['table salt', 'sel de table', 'Tafelsalz'],
    ['sea salt', 'sel de mer|sel marin', 'Meersalz', 'salt'],
    ['pepper', 'poivre', 'Pfeffer'],
    ['black pepper', 'poivre noir', 'schwarzer Pfeffer|schwarzen Pfeffer', 'pepper'],
    ['white pepper', 'poivre blanc', 'weißer Pfeffer|weißen Pfeffer', 'black pepper'],
    ['paprika|ground paprika', 'paprika|paprika moulu', 'Paprikapulver', 'smoked paprika'],
    ['smoked paprika', 'paprika fumé', 'geräuchertes Paprikapulver|Räucherpaprika', 'paprika'],
    ['cayenne pepper|cayenne', 'piment de Cayenne|poivre de Cayenne', 'Cayennepfeffer'],
    ['chili flakes|chilli flakes|red pepper flakes', 'flocons de piment fort|flocons de piment|flocons de piments', 'Chiliflocken'],
    ['peppercorn/peppercorns', 'grain de poivre/grains de poivre', 'Pfefferkorn/Pfefferkörner'],
    ['chili powder|chilli powder', 'poudre de chili|poudre de piment', 'Chilipulver'],
    ['garlic powder', 'poudre d’ail|ail en poudre', 'Knoblauchpulver'],
    ['onion powder', 'poudre d’oignon|oignon en poudre', 'Zwiebelpulver'],
    ['ground ginger|ginger powder', 'gingembre moulu|gingembre en poudre', 'Ingwerpulver'],
    ['dried basil', 'basilic séché', 'getrocknetes Basilikum'],
    ['dried parsley', 'persil séché', 'getrocknete Petersilie'],
    ['cinnamon', 'cannelle', 'Zimt'],
    ['nutmeg', 'noix de muscade|muscade', 'Muskatnuss|Muskat'],
    ['cumin', 'cumin', 'Kreuzkümmel|Cumin'],
    ['caraway|caraway seeds', 'carvi|graines de carvi', 'Kümmel'],
    ['coriander seeds|coriander seed', 'graines de coriandre|graine de coriandre', 'Koriandersamen'],
    ['ground coriander', 'coriandre moulue|coriandre en poudre', 'gemahlener Koriander|Korianderpulver'],
    ['turmeric', 'curcuma', 'Kurkuma'],
    ['curry powder', 'poudre de cari|poudre de curry|cari en poudre', 'Currypulver'],
    ['oregano', 'origan', 'Oregano', 'marjoram'],
    ['marjoram', 'marjolaine', 'Majoran', 'oregano'],
    ['thyme', 'thym', 'Thymian', 'oregano'],
    ['rosemary', 'romarin', 'Rosmarin', 'thyme'],
    ['sage', 'sauge', 'Salbei'],
    ['bay leaf/bay leaves', 'feuille de laurier/feuilles de laurier', 'Lorbeerblatt/Lorbeerblätter'],
  ],
  Frozen: [
    ['ice cream', 'crème glacée|glace', 'Eiscreme|Speiseeis'],
    ['vanilla ice cream', 'crème glacée à la vanille|glace à la vanille', 'Vanilleeis'],
    ['frozen pizza', 'pizza surgelée/pizzas surgelées|pizza congelée/pizzas congelées', 'Tiefkühlpizza'],
  ],
  Snacks: [
    ['potato chips|chips', 'croustilles|croustilles de pommes de terre|chips', 'Kartoffelchips|Chips'],
    ['tortilla chips', 'croustilles de maïs|croustilles de tortilla', 'Tortillachips'],
    ['cookie/cookies', 'biscuit/biscuits', 'Keks/Kekse'],
    ['cracker/crackers', 'craquelin/craquelins|biscuit soda/biscuits soda', 'Cracker'],
    ['popcorn', 'maïs soufflé|popcorn', 'Popcorn'],
  ],
  Beverages: [
    ['water', 'eau', 'Wasser'],
    ['sparkling water', 'eau pétillante|eau gazéifiée|eau gazeuse', 'Sprudelwasser|Mineralwasser mit Kohlensäure'],
    ['coffee', 'café', 'Kaffee'],
    ['tea', 'thé', 'Tee'],
    ['apple juice', 'jus de pomme|jus de pommes', 'Apfelsaft'],
    ['orange juice', 'jus d’orange|jus d’oranges', 'Orangensaft'],
    ['lemon juice', 'jus de citron', 'Zitronensaft', 'lime juice'],
    ['lime juice', 'jus de lime|jus de citron vert', 'Limettensaft', 'lemon juice'],
    ['juice', 'jus', 'Saft'],
    ['beer', 'bière/bières', 'Bier'],
    ['wine', 'vin', 'Wein'],
    ['white wine', 'vin blanc', 'Weißwein'],
    ['red wine', 'vin rouge', 'Rotwein'],
    ['rum', 'rhum', 'Rum'],
  ],
  Household: [
    ['paper towels', 'essuie-tout|papier essuie-tout', 'Küchenrolle|Küchenpapier'],
    ['toilet paper', 'papier hygiénique|papier de toilette|papier toilette', 'Toilettenpapier|Klopapier'],
    ['dish soap|dishwashing liquid', 'savon à vaisselle|liquide à vaisselle|liquide vaisselle', 'Spülmittel'],
    ['parchment paper|baking paper', 'papier parchemin|papier cuisson|papier sulfurisé', 'Backpapier'],
    ['aluminum foil|aluminium foil', 'papier d’aluminium|papier aluminium', 'Alufolie'],
    ['garbage bags|trash bags', 'sacs à ordures|sac à ordures|sacs poubelles|sac poubelle', 'Müllbeutel|Müllsäcke'],
  ],
}

export const aisles = [...Object.keys(catalogue), 'Other']

// Keep offsets into the original string so amounts, preparation and punctuation
// survive both directions of the switch. Try compounds before single words.
function fold(text) {
  return text.toLowerCase().normalize('NFC')
    .replaceAll('œ', 'oe').replaceAll('æ', 'ae')
    .replaceAll('ä', 'ae').replaceAll('ö', 'oe').replaceAll('ü', 'ue').replaceAll('ß', 'ss')
    .normalize('NFD').replace(/\p{M}/gu, '')
}

function key(text) {
  return fold(text).replace(/[^a-z]+/g, ' ').trim()
}

const directory = []
const aliases = new Map()
const countForms = new Map()
let longest = 1
for (const [aisle, rows] of Object.entries(catalogue)) {
  for (const [english, french, german, options] of rows) {
    const forms = { en: english.split('|'), ca: french.split('|'), de: german.split('|') }
    const en = forms.en[0].split('/')
    const ca = forms.ca[0].split('/')
    const de = forms.de[0].split('/')
    const entry = { aisle, en: en[0], ca: ca[0], de: de[0], substitutes: options ? options.split(',') : [] }
    const plural = { en: en[1] ?? en[0], ca: ca[1] ?? ca[0], de: de[1] ?? de[0] }
    const terms = new Set()
    for (const names of Object.values(forms)) {
      for (const name of names) {
        const pair = name.split('/')
        pair.forEach((alias, number) => {
          if (pair.length === 2) countForms.set(alias.toLowerCase(), pair)
          const term = key(alias)
          terms.add(term)
          longest = Math.max(longest, term.split(' ').length)
          aliases.set(term, { entry, plural, isPlural: number === 1 })
        })
      }
    }
    directory.push({ entry, terms: [...terms] })
  }
}

const article = /(^|[^\p{L}])(?:de(?:\s+la)?\s+|du\s+|des\s+|(?:de\s+l|d)['’])\s*$/iu

export function searchIngredients(query = '') {
  const search = key(query.trim().replace(/^(?:de(?:\s+la)?\s+|du\s+|des\s+|(?:de\s+l|d)['’])/iu, ''))
  return directory.filter(({ terms }) => terms.some(term => term.includes(search)))
    .map(({ entry }) => entry)
}

function match(line) {
  const words = [...line.matchAll(/[\p{L}\p{M}]+/gu)]
  for (let i = 0; i < words.length; i++) {
    const start = words[i].index
    // In a teaspoon measure "thé" or "café" names the spoon.
    if (/^(th[ée]|caf[ée])$/iu.test(words[i][0]) &&
        /\b(?:cuill[èe]res?|cuill|c)\.?\s*[àa]\.?\s*$/iu.test(line.slice(0, start))) continue
    let best
    let end = start
    let term = ''
    for (let j = i; j < Math.min(i + longest, words.length); j++) {
      const word = words[j]
      if (!/^[\s'’‐‑-]*$/.test(line.slice(end, word.index))) break
      end = word.index + word[0].length
      term += (term ? ' ' : '') + fold(word[0])
      // Capitalization distinguishes these German nouns from French spellings.
      let alias = term
      if (term === 'paprika' && word[0] === 'Paprika') alias = 'bell pepper'
      if (/^champignons?$/.test(term) && word[0] === term) {
        alias = term === 'champignon' ? 'mushroom' : 'mushrooms'
      }
      const value = aliases.get(alias)
      if (value) best = { ...value, start, end }
    }
    if (best) return best
  }
}

// Unknown products may still have reliable aisle clues. Never invent a
// translation or a substitution just because an aisle was inferred.
const hints = [
  ['Household', /\b(soap|detergent|tissues|shampoo|seife|waschmittel|reiniger|spuelmittel|zahnpasta|savon|lessive|dentifrice|nettoyant)\b/],
  ['Beverages', /\b(soda|cola|lemonade|limonade|sprudel|cider|drinks?|boissons?|cidre)\b/],
  ['Bakery', /\b(croissants?|muffins?|loaf|loaves|baguettes?|bagels?|rolls?|cake|kuchen|gebaeck|gateaux?|viennoiseries?)\b/],
  ['Dairy & eggs', /\b(dairy|brie|camembert|skyr|milchprodukte)\b/],
  ['Meat & seafood', /\b(meat|seafood|poultry|fleisch|gefluegel|meeresfruechte|ribs|duck|ente|scallops|viande|fruits de mer|volaille|canard|petoncles)\b/],
  ['Pantry', /\b(can|canned|tinned|dried|jar|dose|glas|sauce|sosse|soup|suppe|macaroni|penne|fusilli|lasagna|lasagne|conserves?|soupe)\b/],
  ['Herbs & spices', /\b(spices?|seasoning|peppercorns?|gewuerze?|gewuerzmischung|pfefferkoerner|epices?|assaisonnement)\b/],
  ['Baking', /\b(baking|backzutaten|nuts|nuesse|sprinkles|streusel)\b/],
  ['Snacks', /\b(snacks?|candy|suessigkeiten|pretzels?|gummies|gummibaerchen|bonbons?|collations?)\b/],
  ['Produce', /\b(fruits?|vegetables?|obst|gemuese|berries|beeren|greens|herbs|kraeuter|salad|salat|salade|legumes?|herbes)\b/],
]

export function lookup(line) {
  const value = match(line)
  const text = key(line)
  const frozen = /\b(frozen|tk|tiefkuehl\w*|tiefgekuehlt\w*|gefroren\w*|(?:sur|con)gelee?s?)\b/.test(text)
  const canned = /\b(cans?|canned|tinned|dosen?|en conserve|en boite|boites? de)\b/.test(text)
  const aisle = frozen ? 'Frozen' :
    canned && ['Produce', 'Meat & seafood'].includes(value?.entry.aisle) ? 'Pantry' :
    value?.entry.aisle ?? hints.find(([, pattern]) => pattern.test(text))?.[0] ?? 'Other'
  return { en: '', ca: '', de: '', substitutes: [], ...value?.entry, aisle }
}

// Reuse the exact term and language in prose, including alternate spellings.
// Only change a complete noun with a known singular/plural pair.
export function countedName(name, quantity) {
  const pair = countForms.get(name.toLowerCase())
  if (!pair) return name
  const word = pair[quantity > 1 ? 1 : 0]
  return /^\p{Lu}/u.test(name) ? word[0].toUpperCase() + word.slice(1) : word
}

export function localize(line, region) {
  if (!['en', 'ca', 'de'].includes(region)) return line
  const value = match(line)
  if (!value) return line
  const before = line.slice(0, value.start)
  const prefix = region === 'ca' ? before : before.replace(article, '$1')
  const plural = /^\s*\d+\s*$/.test(prefix) ? Number(prefix) >= 2 : value.isPlural
  const names = plural ? value.plural : value.entry
  return prefix + names[region] + line.slice(value.end)
}

export function substitute(line, replacement) {
  if (!replacement.trim()) return line
  const value = match(line)
  if (value) return line.slice(0, value.start) + replacement.trim() + line.slice(value.end)

  // For an unrecognized food the name has no known boundary. Keep an initial
  // amount with common units, and any preparation after a comma.
  const prefix = line.match(/^[\d\s.,/¼½¾⅓⅔⅛⅜⅝⅞-]*(?:(?:kg|mg|g|ml|l|tsp|tbsp|tl|el|oz|lbs?|cups?|pieces?|cans?|dosen?|stk)\b\.?\s*)?/i)[0]
  const notes = line.slice(prefix.length).match(/,.*$/)?.[0] ?? ''
  return prefix + replacement.trim() + notes
}
