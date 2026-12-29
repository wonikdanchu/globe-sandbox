# One-shot local expander. Not part of the runtime bundle.
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NODES = ROOT / "public" / "data" / "global-internet-nodes.json"

# iso, nameKo, nameEn, lat, lng, tz or "", weight
CITIES = r"""
KR,수원,Suwon,37.2636,127.0286,,2
KR,성남,Seongnam,37.4200,127.1265,,1
KR,고양,Goyang,37.6584,126.8320,,1
KR,용인,Yongin,37.2411,127.1776,,1
KR,청주,Cheongju,36.6424,127.4890,,1
KR,천안,Cheonan,36.8151,127.1139,,1
KR,전주,Jeonju,35.8242,127.1480,,2
KR,포항,Pohang,36.0190,129.3435,,1
KR,창원,Changwon,35.2280,128.6811,,2
KR,김해,Gimhae,35.2285,128.8894,,1
KR,진주,Jinju,35.1800,128.1076,,1
KR,여수,Yeosu,34.7604,127.6622,,1
KR,순천,Suncheon,34.9506,127.4872,,1
KR,목포,Mokpo,34.8118,126.3922,,1
KR,군산,Gunsan,35.9676,126.7369,,1
KR,원주,Wonju,37.3422,127.9202,,1
KR,춘천,Chuncheon,37.8813,127.7300,,1
KR,강릉,Gangneung,37.7519,128.8761,,1
KR,속초,Sokcho,38.2070,128.5918,,1
KR,안동,Andong,36.5684,128.7294,,1
KR,경주,Gyeongju,35.8562,129.2247,,1
KR,구미,Gumi,36.1195,128.3446,,1
KR,제주,Jeju,33.4996,126.5312,,2
JP,요코하마,Yokohama,35.4437,139.6380,,3
JP,가와사키,Kawasaki,35.5308,139.7029,,2
JP,사이타마,Saitama,35.8617,139.6455,,2
JP,지바,Chiba,35.6074,140.1065,,2
JP,나고야,Nagoya,35.1815,136.9066,,3
JP,교토,Kyoto,35.0116,135.7681,,2
JP,고베,Kobe,34.6901,135.1955,,2
JP,히로시마,Hiroshima,34.3853,132.4553,,2
JP,센다이,Sendai,38.2682,140.8694,,2
JP,니가타,Niigata,37.9161,139.0364,,1
JP,가나자와,Kanazawa,36.5613,136.6562,,1
JP,시즈오카,Shizuoka,34.9756,138.3828,,1
JP,하마마쓰,Hamamatsu,34.7108,137.7261,,1
JP,오카야마,Okayama,34.6551,133.9195,,1
JP,구마모토,Kumamoto,32.8031,130.7079,,1
JP,가고시마,Kagoshima,31.5966,130.5571,,1
JP,나가사키,Nagasaki,32.7503,129.8777,,1
JP,마쓰야마,Matsuyama,33.8392,132.7657,,1
JP,다카마쓰,Takamatsu,34.3428,134.0466,,1
JP,아오모리,Aomori,40.8244,140.7400,,1
JP,하코다테,Hakodate,41.7687,140.7288,,1
JP,아사히카와,Asahikawa,43.7706,142.3650,,1
TW,가오슝,Kaohsiung,22.6273,120.3014,,2
TW,타이중,Taichung,24.1477,120.6736,,2
TW,타이난,Tainan,22.9997,120.2270,,2
TW,신주,Hsinchu,24.8138,120.9675,,1
TW,지룽,Keelung,25.1276,121.7392,,1
TW,화롄,Hualien,23.9872,121.6015,,1
CN,톈진,Tianjin,39.3434,117.3616,,3
CN,칭다오,Qingdao,36.0671,120.3826,,2
CN,다롄,Dalian,38.9140,121.6147,,2
CN,샤먼,Xiamen,24.4798,118.0894,,2
CN,푸저우,Fuzhou,26.0745,119.2965,,2
CN,닝보,Ningbo,29.8683,121.5440,,2
CN,원저우,Wenzhou,27.9938,120.6994,,1
CN,쑤저우,Suzhou,31.2989,120.5853,,2
CN,우시,Wuxi,31.4912,120.3119,,1
CN,난징,Nanjing,32.0603,118.7969,,2
CN,항저우,Hangzhou,30.2741,120.1551,,2
CN,허페이,Hefei,31.8206,117.2272,,1
CN,지난,Jinan,36.6512,117.1201,,2
CN,정저우,Zhengzhou,34.7466,113.6254,,2
CN,우한,Wuhan,30.5928,114.3055,,3
CN,창사,Changsha,28.2282,112.9388,,2
CN,난창,Nanchang,28.6820,115.8579,,1
CN,쿤밍,Kunming,25.0389,102.7183,,2
CN,구이양,Guiyang,26.6470,106.6302,,1
CN,난닝,Nanning,22.8170,108.3665,,1
CN,하이커우,Haikou,20.0440,110.1999,,1
CN,싼야,Sanya,18.2528,109.5119,,1
CN,시안,Xi'an,34.3416,108.9398,,2
CN,란저우,Lanzhou,36.0611,103.8343,,1
CN,시닝,Xining,36.6171,101.7782,,1
CN,인촨,Yinchuan,38.4872,106.2309,,1
CN,후허하오터,Hohhot,40.8426,111.7492,,1
CN,창춘,Changchun,43.8171,125.3235,,1
CN,하얼빈,Harbin,45.8038,126.5349,,2
CN,선양,Shenyang,41.8057,123.4315,,2
CN,창저우,Changzhou,31.8107,119.9740,,1
CN,양저우,Yangzhou,32.3932,119.4127,,1
CN,샤오싱,Shaoxing,30.0303,120.5802,,1
CN,자싱,Jiaxing,30.7461,120.7555,,1
CN,취안저우,Quanzhou,24.8741,118.6757,,1
CN,산터우,Shantou,23.3541,116.6820,,1
CN,잔장,Zhanjiang,21.2707,110.3594,,1
CN,주하이,Zhuhai,22.2710,113.5767,,1
CN,중산,Zhongshan,22.5176,113.3928,,1
CN,둥관,Dongguan,23.0207,113.7518,,2
CN,포산,Foshan,23.0218,113.1219,,2
CN,후이저우,Huizhou,23.1115,114.4162,,1
CN,뤄양,Luoyang,34.6197,112.4540,,1
CN,타이위안,Taiyuan,37.8706,112.5489,,1
CN,스자좡,Shijiazhuang,38.0428,114.5149,,1
CN,바오딩,Baoding,38.8739,115.4646,,1
CN,탕산,Tangshan,39.6305,118.1802,,1
CN,친황다오,Qinhuangdao,39.9354,119.5996,,1
CN,웨이하이,Weihai,37.5131,122.1204,,1
CN,옌타이,Yantai,37.4638,121.4479,,1
CN,쯔보,Zibo,36.8131,118.0549,,1
CN,린이,Linyi,35.1041,118.3564,,1
CN,쉬저우,Xuzhou,34.2044,117.2858,,1
CN,롄윈강,Lianyungang,34.5967,119.2216,,1
CN,난퉁,Nantong,31.9802,120.8943,,1
HK,주룽,Kowloon,22.3193,114.1694,,2
VN,하이퐁,Haiphong,20.8449,106.6881,,2
VN,다낭,Da Nang,16.0544,108.2022,,2
VN,껀터,Can Tho,10.0452,105.7469,,1
VN,후에,Hue,16.4637,107.5909,,1
VN,냐짱,Nha Trang,12.2388,109.1967,,1
VN,빈,Vinh,18.6796,105.6813,,1
VN,붕따우,Vung Tau,10.3460,107.0843,,1
TH,치앙마이,Chiang Mai,18.7883,98.9853,,2
TH,파타야,Pattaya,12.9236,100.8825,,1
TH,콘깬,Khon Kaen,16.4419,102.8360,,1
TH,핫야이,Hat Yai,7.0084,100.4767,,1
TH,푸껫,Phuket,7.8804,98.3923,,1
TH,나콘랏차시마,Nakhon Ratchasima,14.9799,102.0977,,1
MY,페낭,George Town,5.4141,100.3288,,2
MY,조호르바루,Johor Bahru,1.4927,103.7414,,2
MY,이포,Ipoh,4.5975,101.0901,,1
MY,쿠칭,Kuching,1.5533,110.3592,,1
MY,코타키나발루,Kota Kinabalu,5.9804,116.0735,,1
MY,말라카,Malacca,2.1896,102.2501,,1
ID,수라바야,Surabaya,-7.2575,112.7521,Asia/Jakarta,2
ID,반둥,Bandung,-6.9175,107.6191,Asia/Jakarta,2
ID,메단,Medan,3.5952,98.6722,Asia/Jakarta,2
ID,스마랑,Semarang,-6.9667,110.4167,Asia/Jakarta,1
ID,욕야카르타,Yogyakarta,-7.7956,110.3695,Asia/Jakarta,1
ID,마카사르,Makassar,-5.1477,119.4327,Asia/Makassar,2
ID,팔렘방,Palembang,-2.9761,104.7754,Asia/Jakarta,1
ID,덴파사르,Denpasar,-8.6705,115.2126,Asia/Makassar,1
ID,발릭파판,Balikpapan,-1.2379,116.8529,Asia/Makassar,1
ID,반다르람풍,Bandar Lampung,-5.3971,105.2668,Asia/Jakarta,1
ID,폰티아나크,Pontianak,-0.0263,109.3425,Asia/Jakarta,1
ID,마나도,Manado,1.4748,124.8421,Asia/Makassar,1
PH,세부,Cebu,10.3157,123.8854,,2
PH,다바오,Davao,7.1907,125.4553,,2
PH,일로일로,Iloilo,10.7202,122.5621,,1
PH,바콜로드,Bacolod,10.6765,122.9509,,1
PH,카가얀데오로,Cagayan de Oro,8.4542,124.6319,,1
PH,잠보앙가,Zamboanga,6.9214,122.0790,,1
PH,바기오,Baguio,16.4023,120.5960,,1
KH,시엠레아프,Siem Reap,13.3633,103.8564,,1
KH,시아누크빌,Sihanoukville,10.6253,103.5234,,1
MM,만달레이,Mandalay,21.9588,96.0891,,2
MM,네피도,Naypyidaw,19.7633,96.0785,,1
MM,몰라미야인,Mawlamyine,16.4905,97.6282,,1
LA,루앙프라방,Luang Prabang,19.8845,102.1348,,1
IN,푸네,Pune,18.5204,73.8567,,2
IN,아마다바드,Ahmedabad,23.0225,72.5714,,2
IN,자이푸르,Jaipur,26.9124,75.7873,,2
IN,수라트,Surat,21.1702,72.8311,,2
IN,러크나우,Lucknow,26.8467,80.9462,,2
IN,칸푸르,Kanpur,26.4499,80.3319,,1
IN,나그푸르,Nagpur,21.1458,79.0882,,1
IN,인도르,Indore,22.7196,75.8577,,1
IN,보팔,Bhopal,23.2599,77.4126,,1
IN,파트나,Patna,25.5941,85.1376,,1
IN,코치,Kochi,9.9312,76.2673,,2
IN,코임바토르,Coimbatore,11.0168,76.9558,,1
IN,비사카파트남,Visakhapatnam,17.6868,83.2185,,2
IN,찬디가르,Chandigarh,30.7333,76.7794,,1
IN,바도다라,Vadodara,22.3072,73.1812,,1
IN,구와하티,Guwahati,26.1445,91.7362,,1
IN,티루바난타푸람,Thiruvananthapuram,8.5241,76.9366,,1
IN,마두라이,Madurai,9.9252,78.1198,,1
IN,바рана시,Varanasi,25.3176,82.9739,,1
IN,아그라,Agra,27.1767,78.0081,,1
IN,암리차르,Amritsar,31.6340,74.8723,,1
IN,잠셰드푸르,Jamshedpur,22.8046,86.2029,,1
IN,라이푸르,Raipur,21.2514,81.6296,,1
IN,란치,Ranchi,23.3441,85.3096,,1
IN,부바네스와르,Bhubaneswar,20.2961,85.8245,,1
IN,고아,Panaji,15.4909,73.8278,,1
PK,라호르,Lahore,31.5204,74.3587,,3
PK,파이살라바드,Faisalabad,31.4504,73.1350,,2
PK,라왈핀디,Rawalpindi,33.5651,73.0169,,2
PK,물탄,Multan,30.1575,71.5249,,1
PK,페샤와르,Peshawar,34.0151,71.5249,,1
PK,퀘타,Quetta,30.1798,66.9750,,1
PK,하이데라바드,Hyderabad PK,25.3960,68.3578,,1
BD,치타공,Chittagong,22.3569,91.7832,,2
BD,쿨나,Khulna,22.8456,89.5403,,1
BD,라지샤히,Rajshahi,24.3745,88.6042,,1
BD,실렛,Sylhet,24.8949,91.8687,,1
LK,캔디,Kandy,7.2906,80.6337,,1
LK,갈레,Galle,6.0535,80.2210,,1
NP,포카라,Pokhara,28.2096,83.9856,,1
AE,아부다비,Abu Dhabi,24.4539,54.3773,,2
AE,샤르자,Sharjah,25.3463,55.4209,,1
SA,제다,Jeddah,21.4858,39.1925,,3
SA,담맘,Dammam,26.4207,50.0888,,2
SA,메디나,Medina,24.5247,39.5692,,2
SA,메카,Mecca,21.3891,39.8579,,2
SA,타이프,Taif,21.2703,40.4158,,1
QA,알라이얀,Al Rayyan,25.2919,51.4244,,1
KW,알아마디,Ahmadi,29.0769,48.0838,,1
OM,살랄라,Salalah,17.0151,54.0924,,1
BH,무하라크,Muharraq,26.2572,50.6119,,1
IQ,바스라,Basra,30.5085,47.7804,,2
IQ,모술,Mosul,36.3350,43.1189,,2
IQ,아르빌,Erbil,36.1911,44.0092,,1
IR,마슈하드,Mashhad,36.2605,59.6168,,2
IR,이스파한,Isfahan,32.6546,51.6680,,2
IR,시라즈,Shiraz,29.5918,52.5837,,2
IR,타브리즈,Tabriz,38.0962,46.2738,,2
IR,아바즈,Ahvaz,31.3183,48.6706,,1
JO,이르비드,Irbid,32.5568,35.8469,,1
JO,아카바,Aqaba,29.5321,35.0063,,1
IL,텔아비브,Tel Aviv,32.0853,34.7818,,2
IL,하이파,Haifa,32.7940,34.9896,,1
LB,트리폴리,Tripoli LB,34.4367,35.8497,,1
TR,이즈미르,Izmir,38.4237,27.1428,,2
TR,부르사,Bursa,40.1826,29.0665,,2
TR,안탈리아,Antalya,36.8969,30.7133,,2
TR,아다나,Adana,37.0000,35.3213,,1
TR,가지안테프,Gaziantep,37.0662,37.3833,,1
TR,콘야,Konya,37.8746,32.4932,,1
TR,트라브존,Trabzon,41.0027,39.7168,,1
GB,버밍엄,Birmingham,52.4862,-1.8904,,2
GB,맨체스터,Manchester,53.4808,-2.2426,,2
GB,글래스고,Glasgow,55.8642,-4.2518,,2
GB,리버풀,Liverpool,53.4084,-2.9916,,2
GB,리즈,Leeds,53.8008,-1.5491,,2
GB,에든버러,Edinburgh,55.9533,-3.1883,,2
GB,브리스틀,Bristol,51.4545,-2.5879,,1
GB,셰필드,Sheffield,53.3811,-1.4701,,1
GB,뉴캐슬,Newcastle,54.9783,-1.6178,,1
GB,카디프,Cardiff,51.4816,-3.1791,,1
GB,벨파스트,Belfast,54.5973,-5.9301,,1
GB,노팅엄,Nottingham,52.9548,-1.1581,,1
GB,사우샘프턴,Southampton,50.9097,-1.4044,,1
GB,플리머스,Plymouth,50.3755,-4.1427,,1
GB,애버딘,Aberdeen,57.1497,-2.0943,,1
IE,코크,Cork,51.8985,-8.4756,,1
IE,골웨이,Galway,53.2707,-9.0568,,1
IE,리머릭,Limerick,52.6638,-8.6267,,1
FR,마르세유,Marseille,43.2965,5.3698,,2
FR,리옹,Lyon,45.7640,4.8357,,2
FR,툴루즈,Toulouse,43.6047,1.4442,,2
FR,니스,Nice,43.7102,7.2620,,2
FR,낭트,Nantes,47.2184,-1.5536,,1
FR,스트라스부르,Strasbourg,48.5734,7.7521,,1
FR,몽펠리에,Montpellier,43.6108,3.8767,,1
FR,보르도,Bordeaux,44.8378,-0.5792,,2
FR,릴,Lille,50.6292,3.0573,,2
FR,렌,Rennes,48.1173,-1.6778,,1
FR,르아브르,Le Havre,49.4944,0.1079,,1
FR,툴롱,Toulon,43.1242,5.9280,,1
DE,함부르크,Hamburg,53.5511,9.9937,,3
DE,뮌헨,Munich,48.1351,11.5820,,3
DE,쾰른,Cologne,50.9375,6.9603,,2
DE,프랑크푸르트,Frankfurt,50.1109,8.6821,,2
DE,슈투트가르트,Stuttgart,48.7758,9.1829,,2
DE,뒤셀도르프,Dusseldorf,51.2277,6.7735,,2
DE,도르트문트,Dortmund,51.5136,7.4653,,1
DE,에센,Essen,51.4556,7.0116,,1
DE,라이프치히,Leipzig,51.3397,12.3731,,2
DE,브레멘,Bremen,53.0793,8.8017,,1
DE,드레스덴,Dresden,51.0504,13.7373,,1
DE,하노버,Hanover,52.3759,9.7320,,1
DE,뉘른베르크,Nuremberg,49.4521,11.0767,,1
DE,킬,Kiel,54.3233,10.1228,,1
DE,로스토크,Rostock,54.0924,12.0991,,1
NL,로테르담,Rotterdam,51.9244,4.4777,,2
NL,헤이그,The Hague,52.0705,4.3007,,2
NL,위트레흐트,Utrecht,52.0907,5.1214,,1
NL,에인트호번,Eindhoven,51.4416,5.4697,,1
NL,흐로닝언,Groningen,53.2194,6.5665,,1
BE,안트베르펜,Antwerp,51.2194,4.4025,,2
BE,겐트,Ghent,51.0543,3.7174,,1
BE,리에주,Liege,50.6326,5.5797,,1
BE,브뤼허,Bruges,51.2093,3.2247,,1
CH,취리히,Zurich,47.3769,8.5417,,2
CH,제네바,Geneva,46.2044,6.1432,,2
CH,바젤,Basel,47.5596,7.5886,,1
CH,베른,Bern,46.9480,7.4474,,1
CH,로잔,Lausanne,46.5197,6.6323,,1
AT,그라츠,Graz,47.0707,15.4395,,1
AT,린츠,Linz,48.3069,14.2858,,1
AT,잘츠부르크,Salzburg,47.8095,13.0550,,1
AT,인스브루크,Innsbruck,47.2692,11.4041,,1
IT,밀라노,Milan,45.4642,9.1900,,3
IT,나폴리,Naples,40.8518,14.2681,,2
IT,토리노,Turin,45.0703,7.6869,,2
IT,피렌체,Florence,43.7696,11.2558,,2
IT,볼로냐,Bologna,44.4949,11.3426,,1
IT,제노바,Genoa,44.4056,8.9463,,2
IT,베네치아,Venice,45.4408,12.3155,,1
IT,팔레르모,Palermo,38.1157,13.3615,,1
IT,바리,Bari,41.1171,16.8719,,1
IT,카타니아,Catania,37.5079,15.0830,,1
IT,베로나,Verona,45.4384,10.9916,,1
ES,바르셀로나,Barcelona,41.3874,2.1686,,3
ES,발렌시아,Valencia,39.4699,-0.3763,,2
ES,세비야,Seville,37.3891,-5.9845,,2
ES,사라고사,Zaragoza,41.6488,-0.8891,,1
ES,말라가,Malaga,36.7213,-4.4214,,2
ES,빌바오,Bilbao,43.2630,-2.9350,,1
ES,알리칸테,Alicante,38.3452,-0.4810,,1
ES,무르시아,Murcia,37.9922,-1.1307,,1
ES,비고,Vigo,42.2406,-8.7207,,1
ES,라코루냐,A Coruna,43.3623,-8.4115,,1
PT,포르투,Porto,41.1579,-8.6291,,2
PT,브라가,Braga,41.5454,-8.4265,,1
PT,파루,Faro,37.0194,-7.9304,,1
PT,코임브라,Coimbra,40.2033,-8.4103,,1
PL,크라쿠프,Krakow,50.0647,19.9450,,2
PL,우치,Lodz,51.7592,19.4560,,1
PL,브로츠와프,Wroclaw,51.1079,17.0385,,1
PL,포즈난,Poznan,52.4064,16.9252,,1
PL,그단스크,Gdansk,54.3520,18.6466,,2
PL,슈체친,Szczecin,53.4285,14.5528,,1
CZ,브르노,Brno,49.1951,16.6068,,1
CZ,오스트라바,Ostrava,49.8209,18.2625,,1
SK,코시체,Kosice,48.7164,21.2611,,1
HU,데브레첸,Debrecen,47.5316,21.6273,,1
RO,클루지나포카,Cluj-Napoca,46.7712,23.6236,,1
RO,티미쇼아라,Timisoara,45.7489,21.2087,,1
RO,콘스탄차,Constanta,44.1598,28.6348,,1
RO,이아시,Iasi,47.1585,27.6014,,1
BG,플로브디프,Plovdiv,42.1354,24.7453,,1
BG,바르나,Varna,43.2141,27.9147,,1
GR,테살로니키,Thessaloniki,40.6401,22.9444,,2
GR,파트라,Patras,38.2466,21.7346,,1
GR,이라클리오,Heraklion,35.3387,25.1442,,1
HR,스플리트,Split,43.5081,16.4402,,1
HR,리예카,Rijeka,45.3271,14.4422,,1
RS,노비사드,Novi Sad,45.2671,19.8335,,1
SI,마리보르,Maribor,46.5547,15.6459,,1
SE,예테보리,Gothenburg,57.7089,11.9746,,2
SE,말뫼,Malmo,55.6050,13.0038,,1
SE,웁살라,Uppsala,59.8586,17.6389,,1
NO,베르겐,Bergen,60.3913,5.3221,,1
NO,트론헤임,Trondheim,63.4305,10.3951,,1
NO,스타방에르,Stavanger,58.9700,5.7331,,1
DK,오르후스,Aarhus,56.1629,10.2039,,1
DK,오덴세,Odense,55.4038,10.4024,,1
DK,올보르,Aalborg,57.0488,9.9217,,1
FI,탐페레,Tampere,61.4978,23.7610,,1
FI,투르쿠,Turku,60.4518,22.2666,,1
FI,오울루,Oulu,65.0121,25.4651,,1
EE,타르투,Tartu,58.3780,26.7290,,1
LV,다우가프필스,Daugavpils,55.8747,26.5362,,1
LT,카우나스,Kaunas,54.8985,23.9036,,1
UA,하르키우,Kharkiv,49.9935,36.2304,,2
UA,오데사,Odesa,46.4825,30.7233,,2
UA,드니프로,Dnipro,48.4647,35.0462,,1
UA,리비우,Lviv,49.8397,24.0297,,1
BY,호멜,Gomel,52.4345,30.9754,,1
RU,상트페테르부르크,Saint Petersburg,59.9311,30.3609,Europe/Moscow,3
RU,노보시비르스크,Novosibirsk,55.0084,82.9357,Asia/Novosibirsk,2
RU,예카테린부르크,Yekaterinburg,56.8389,60.6057,Asia/Yekaterinburg,2
RU,니즈니노브고로드,Nizhny Novgorod,56.2965,43.9361,Europe/Moscow,1
RU,카잔,Kazan,55.8304,49.0661,Europe/Moscow,2
RU,첼랴빈스크,Chelyabinsk,55.1644,61.4368,Asia/Yekaterinburg,1
RU,사마라,Samara,53.1959,50.1002,Europe/Samara,1
RU,옴스크,Omsk,54.9885,73.3242,Asia/Omsk,1
RU,로스토프나도누,Rostov-on-Don,47.2357,39.7015,Europe/Moscow,1
RU,우파,Ufa,54.7388,55.9721,Asia/Yekaterinburg,1
RU,크라스노야르스크,Krasnoyarsk,56.0153,92.8932,Asia/Krasnoyarsk,1
RU,보로네시,Voronezh,51.6720,39.1843,Europe/Moscow,1
RU,페름,Perm,58.0105,56.2502,Asia/Yekaterinburg,1
RU,볼고그라드,Volgograd,48.7080,44.5133,Europe/Volgograd,1
RU,크라스노다르,Krasnodar,45.0355,38.9753,Europe/Moscow,1
RU,블라디보스토크,Vladivostok,43.1155,131.8855,Asia/Vladivostok,2
RU,이르쿠츠크,Irkutsk,52.2869,104.3050,Asia/Irkutsk,1
RU,하바롭스크,Khabarovsk,48.4827,135.0838,Asia/Vladivostok,1
US,로스앤젤레스,Los Angeles,34.0522,-118.2437,America/Los_Angeles,3
US,샌디에이고,San Diego,32.7157,-117.1611,America/Los_Angeles,2
US,샌프란시스코,San Francisco,37.7749,-122.4194,America/Los_Angeles,3
US,새너제이,San Jose,37.3382,-121.8863,America/Los_Angeles,2
US,새크라멘토,Sacramento,38.5816,-121.4944,America/Los_Angeles,1
US,오클랜드,Oakland,37.8044,-122.2712,America/Los_Angeles,2
US,시애틀,Seattle,47.6062,-122.3321,America/Los_Angeles,2
US,포틀랜드,Portland,45.5152,-122.6784,America/Los_Angeles,2
US,라스베이거스,Las Vegas,36.1699,-115.1398,America/Los_Angeles,2
US,피닉스,Phoenix,33.4484,-112.0740,America/Phoenix,2
US,솔트레이크시티,Salt Lake City,40.7608,-111.8910,America/Denver,1
US,덴버,Denver,39.7392,-104.9903,America/Denver,2
US,앨버커키,Albuquerque,35.0844,-106.6504,America/Denver,1
US,댈러스,Dallas,32.7767,-96.7970,America/Chicago,2
US,휴스턴,Houston,29.7604,-95.3698,America/Chicago,3
US,오스틴,Austin,30.2672,-97.7431,America/Chicago,2
US,샌안토니오,San Antonio,29.4241,-98.4936,America/Chicago,2
US,시카고,Chicago,41.8781,-87.6298,America/Chicago,3
US,미니애폴리스,Minneapolis,44.9778,-93.2650,America/Chicago,2
US,세인트루이스,St. Louis,38.6270,-90.1994,America/Chicago,1
US,캔자스시티,Kansas City,39.0997,-94.5786,America/Chicago,1
US,뉴올리언스,New Orleans,29.9511,-90.0715,America/Chicago,2
US,멤피스,Memphis,35.1495,-90.0490,America/Chicago,1
US,밀워키,Milwaukee,43.0389,-87.9065,America/Chicago,1
US,디트로이트,Detroit,42.3314,-83.0458,America/Detroit,2
US,클리블랜드,Cleveland,41.4993,-81.6944,America/New_York,1
US,콜럼버스,Columbus,39.9612,-82.9988,America/New_York,1
US,인디애나폴리스,Indianapolis,39.7684,-86.1581,America/Indiana/Indianapolis,1
US,내슈빌,Nashville,36.1627,-86.7816,America/Chicago,1
US,애틀랜타,Atlanta,33.7490,-84.3880,America/New_York,2
US,샬럿,Charlotte,35.2271,-80.8431,America/New_York,2
US,마이애미,Miami,25.7617,-80.1918,America/New_York,2
US,탬파,Tampa,27.9506,-82.4572,America/New_York,2
US,올랜도,Orlando,28.5383,-81.3792,America/New_York,2
US,잭슨빌,Jacksonville,30.3322,-81.6557,America/New_York,1
US,워싱턴,Washington,38.9072,-77.0369,America/New_York,3
US,볼티모어,Baltimore,39.2904,-76.6122,America/New_York,2
US,필라델피아,Philadelphia,39.9526,-75.1652,America/New_York,2
US,뉴욕,New York,40.7128,-74.0060,America/New_York,3
US,보스턴,Boston,42.3601,-71.0589,America/New_York,2
US,피츠버그,Pittsburgh,40.4406,-79.9959,America/New_York,1
US,버펄로,Buffalo,42.8864,-78.8784,America/New_York,1
US,리치먼드,Richmond,37.5407,-77.4360,America/New_York,1
US,롤리,Raleigh,35.7796,-78.6382,America/New_York,1
US,신시내티,Cincinnati,39.1031,-84.5120,America/New_York,1
US,루이빌,Louisville,38.2527,-85.7585,America/Kentucky/Louisville,1
US,버밍엄 US,Birmingham US,33.5186,-86.8104,America/Chicago,1
US,오클라호마시티,Oklahoma City,35.4676,-97.5164,America/Chicago,1
US,털사,Tulsa,36.1540,-95.9928,America/Chicago,1
US,오마하,Omaha,41.2565,-95.9345,America/Chicago,1
US,디모인,Des Moines,41.5868,-93.6250,America/Chicago,1
US,매디슨,Madison,43.0731,-89.4012,America/Chicago,1
US,그랜드래피즈,Grand Rapids,42.9634,-85.6681,America/Detroit,1
US,톨레도,Toledo,41.6528,-83.5379,America/New_York,1
US,로체스터,Rochester,43.1566,-77.6088,America/New_York,1
US,하트퍼드,Hartford,41.7658,-72.6734,America/New_York,1
US,프로비던스,Providence,41.8240,-71.4128,America/New_York,1
US,포틀랜드 ME,Portland ME,43.6591,-70.2568,America/New_York,1
US,앵커리지,Anchorage,61.2181,-149.9003,America/Anchorage,1
US,호놀룰루,Honolulu,21.3069,-157.8583,Pacific/Honolulu,2
US,스포캔,Spokane,47.6588,-117.4260,America/Los_Angeles,1
US,보이시,Boise,43.6150,-116.2023,America/Boise,1
US,리노,Reno,39.5296,-119.8138,America/Los_Angeles,1
US,프레즈노,Fresno,36.7378,-119.7871,America/Los_Angeles,1
US,롱비치,Long Beach,33.7701,-118.1937,America/Los_Angeles,1
US,샌버너디노,San Bernardino,34.1083,-117.2898,America/Los_Angeles,1
US,턱손,Tucson,32.2226,-110.9747,America/Phoenix,1
US,엘패소,El Paso,31.7619,-106.4850,America/Denver,1
US,콜로라도스프링스,Colorado Springs,38.8339,-104.8214,America/Denver,1
US,위치토,Wichita,37.6872,-97.3301,America/Chicago,1
US,리틀록,Little Rock,34.7465,-92.2896,America/Chicago,1
US,잭슨,Jackson,32.2988,-90.1848,America/Chicago,1
US,모빌,Mobile,30.6954,-88.0399,America/Chicago,1
US,서배너,Savannah,32.0809,-81.0912,America/New_York,1
US,찰스턴,Charleston,32.7765,-79.9311,America/New_York,1
US,노퍽,Norfolk,36.8508,-76.2859,America/New_York,1
CA,토론토,Toronto,43.6532,-79.3832,America/Toronto,3
CA,몬트리올,Montreal,45.5017,-73.5673,America/Toronto,2
CA,밴쿠버,Vancouver,49.2827,-123.1207,America/Vancouver,2
CA,캘거리,Calgary,51.0447,-114.0719,America/Edmonton,2
CA,에드먼턴,Edmonton,53.5461,-113.4938,America/Edmonton,2
CA,오타와,Ottawa,45.4215,-75.6972,America/Toronto,2
CA,위니펙,Winnipeg,49.8951,-97.1384,America/Winnipeg,1
CA,퀘벡,Quebec City,46.8139,-71.2080,America/Toronto,1
CA,해밀턴,Hamilton,43.2557,-79.8711,America/Toronto,1
CA,키치너,Kitchener,43.4516,-80.4925,America/Toronto,1
CA,런던 CA,London CA,42.9849,-81.2453,America/Toronto,1
CA,빅토리아,Victoria,48.4284,-123.3656,America/Vancouver,1
CA,핼리팩스,Halifax,44.6488,-63.5752,America/Halifax,1
CA,서스캐툰,Saskatoon,52.1332,-106.6700,America/Regina,1
CA,리자이나,Regina,50.4452,-104.6189,America/Regina,1
CA,윈저,Windsor,42.3149,-83.0364,America/Toronto,1
MX,과달라하라,Guadalajara,20.6597,-103.3496,America/Mexico_City,2
MX,몬테레이,Monterrey,25.6866,-100.3161,America/Monterrey,2
MX,푸에블라,Puebla,19.0414,-98.2063,America/Mexico_City,1
MX,티후아나,Tijuana,32.5149,-117.0382,America/Tijuana,2
MX,레온,Leon,21.1250,-101.6860,America/Mexico_City,1
MX,메리다,Merida,20.9674,-89.5926,America/Merida,1
MX,칸쿤,Cancun,21.1619,-86.8515,America/Cancun,1
MX,베라크루스,Veracruz,19.1738,-96.1342,America/Mexico_City,1
MX,아카풀코,Acapulco,16.8531,-99.8237,America/Mexico_City,1
GT,케트살테낭고,Quetzaltenango,14.8347,-91.5181,,1
SV,산타아나,Santa Ana,13.9942,-89.5597,,1
HN,산페드로술라,San Pedro Sula,15.5042,-88.0250,,1
NI,레온 NI,Leon NI,12.4346,-86.8774,,1
CR,리몬,Limon,9.9910,-83.0360,,1
PA,콜론,Colon,9.3592,-79.9014,,1
CU,산티아고데쿠바,Santiago de Cuba,20.0247,-75.8219,,1
DO,산티아고,Santiago DO,19.4517,-70.6970,,1
JM,몬테고베이,Montego Bay,18.4762,-77.8939,,1
PR,폰세,Ponce,18.0111,-66.6141,,1
CO,메데인,Medellin,6.2442,-75.5812,,2
CO,칼리,Cali,3.4516,-76.5320,,2
CO,바랑키야,Barranquilla,10.9685,-74.7813,,2
CO,카르타헤나,Cartagena,10.3910,-75.4794,,1
VE,마라카ibo,Maracaibo,10.6427,-71.6125,,2
VE,발렌시아 VE,Valencia VE,10.1620,-68.0077,,1
VE,바르키시메토,Barquisimeto,10.0647,-69.3570,,1
EC,과야킬,Guayaquil,-2.1700,-79.9224,,2
EC,쿠엥카,Cuenca,-2.9001,-79.0059,,1
PE,아레키파,Arequipa,-16.4090,-71.5375,,2
PE,트루히요,Trujillo,-8.1116,-79.0288,,1
PE,치클라요,Chiclayo,-6.7714,-79.8409,,1
BO,산타크루스,Santa Cruz,-17.7833,-63.1821,,2
BO,코차밤바,Cochabamba,-17.3895,-66.1568,,1
CL,발파라이소,Valparaiso,-33.0472,-71.6127,,2
CL,콘셉시온,Concepcion,-36.8201,-73.0444,,1
CL,안토파가스타,Antofagasta,-23.6509,-70.3975,,1
AR,코르도바,Cordoba,-31.4201,-64.1888,,2
AR,로사리오,Rosario,-32.9442,-60.6505,,2
AR,멘도사,Mendoza,-32.8895,-68.8458,,1
AR,라플라타,La Plata,-34.9215,-57.9545,,1
AR,마르델플라타,Mar del Plata,-38.0055,-57.5426,,1
UY,살토,Salto,-31.3833,-57.9667,,1
PY,시우다드델에스테,Ciudad del Este,-25.5097,-54.6111,,1
BR,리우데자네이루,Rio de Janeiro,-22.9068,-43.1729,America/Sao_Paulo,3
BR,벨루오리존치,Belo Horizonte,-19.9167,-43.9345,America/Sao_Paulo,2
BR,브라질리아,Brasilia,-15.8267,-47.9218,America/Sao_Paulo,2
BR,살바도르,Salvador,-12.9777,-38.5016,America/Bahia,2
BR,포르탈레자,Fortaleza,-3.7172,-38.5433,America/Fortaleza,2
BR,헤시피,Recife,-8.0476,-34.8770,America/Recife,2
BR,포르투알레그리,Porto Alegre,-30.0346,-51.2177,America/Sao_Paulo,2
BR,쿠리치바,Curitiba,-25.4284,-49.2733,America/Sao_Paulo,2
BR,마나우스,Manaus,-3.1190,-60.0217,America/Manaus,2
BR,벨렝,Belem,-1.4558,-48.4902,America/Belem,1
BR,고이아니아,Goiania,-16.6869,-49.2648,America/Sao_Paulo,1
BR,캄피나스,Campinas,-22.9056,-47.0608,America/Sao_Paulo,1
BR,상루이스,Sao Luis,-2.5307,-44.3068,America/Fortaleza,1
BR,나타우,Natal,-5.7945,-35.2110,America/Fortaleza,1
BR,마세이오,Maceio,-9.6498,-35.7089,America/Maceio,1
BR,비토리아,Vitoria,-20.3155,-40.3128,America/Sao_Paulo,1
BR,플로리아노폴리스,Florianopolis,-27.5954,-48.5480,America/Sao_Paulo,1
BR,캄푸그란지,Campo Grande,-20.4697,-54.6201,America/Campo_Grande,1
EG,알렉산드리아,Alexandria,31.2001,29.9187,,2
EG,기자,Giza,30.0131,31.2089,,2
EG,포트사이드,Port Said,31.2653,32.3019,,1
EG,수에즈,Suez,29.9668,32.5498,,1
EG,룩소르,Luxor,25.6872,32.6396,,1
MA,카사블랑카,Casablanca,33.5731,-7.5898,,2
MA,마라케시,Marrakesh,31.6295,-7.9811,,2
MA,페스,Fes,34.0181,-5.0078,,1
MA,탕헤르,Tangier,35.7595,-5.8340,,1
MA,아가디르,Agadir,30.4278,-9.5981,,1
DZ,오랑,Oran,35.6969,-0.6331,,2
DZ,콘스탄틴,Constantine,36.3650,6.6147,,1
TN,스팍스,Sfax,34.7406,10.7603,,1
LY,벵가지,Benghazi,32.1167,20.0667,,1
NG,라고스,Lagos,6.5244,3.3792,,3
NG,카노,Kano,12.0022,8.5920,,2
NG,이바단,Ibadan,7.3775,3.9470,,2
NG,포트하코트,Port Harcourt,4.8156,7.0498,,1
NG,아부자,Abuja,9.0765,7.3986,,2
GH,쿠마시,Kumasi,6.6885,-1.6244,,1
GH,타코라디,Takoradi,4.8845,-1.7554,,1
CI,아비장,Abidjan,5.3600,-4.0083,,2
CI,야무수크로,Yamoussoukro,6.8276,-5.2893,,1
SN,티에스,Thies,14.7910,-16.9359,,1
CM,두알라,Douala,4.0511,9.7679,,2
CM,야운데,Yaounde,3.8480,11.5021,,1
GA,리브르빌,Libreville,0.4162,9.4673,Africa/Libreville,1
CD,루붐바시,Lubumbashi,-11.6876,27.5026,Africa/Lubumbashi,1
CD,음부지만이,Mbuji-Mayi,-6.1360,23.5898,Africa/Lubumbashi,1
AO,루안다,Luanda,-8.8390,13.2894,,2
AO,벵겔라,Benguela,-12.5763,13.4055,,1
KE,몸바사,Mombasa,-4.0435,39.6682,,2
KE,키수무,Kisumu,-0.0917,34.7680,,1
TZ,다르에스살람,Dar es Salaam,-6.7924,39.2083,,2
TZ,음완자,Mwanza,-2.5164,32.9175,,1
TZ,아루샤,Arusha,-3.3869,36.6830,,1
UG,엔테베,Entebbe,0.0512,32.4637,,1
ET,디레다와,Dire Dawa,9.6009,41.8501,,1
SD,옴두르만,Omdurman,15.6445,32.4777,,1
ZA,요하네스버그,Johannesburg,-26.2041,28.0473,,3
ZA,케이프타운,Cape Town,-33.9249,18.4241,,2
ZA,더반,Durban,-29.8587,31.0218,,2
ZA,프리토리아,Pretoria,-25.7479,28.2293,,2
ZA,포트엘리자베스,Gqeberha,-33.9608,25.6022,,1
ZA,블룸폰테인,Bloemfontein,-29.0852,26.1596,,1
MZ,베이라,Beira,-19.8436,34.8389,,1
ZW,불라와요,Bulawayo,-20.1325,28.6265,,1
ZM,키트웨,Kitwe,-12.8024,28.2132,,1
NA,월비스베이,Walvis Bay,-22.9575,14.5053,,1
BW,프랜시스타운,Francistown,-21.1700,27.5078,,1
MG,토아마시나,Toamasina,-18.1492,49.4023,,1
AU,시드니,Sydney,-33.8688,151.2093,Australia/Sydney,3
AU,멜버른,Melbourne,-37.8136,144.9631,Australia/Melbourne,3
AU,브리즈번,Brisbane,-27.4698,153.0251,Australia/Brisbane,2
AU,퍼스,Perth,-31.9505,115.8605,Australia/Perth,2
AU,애들레이드,Adelaide,-34.9285,138.6007,Australia/Adelaide,2
AU,골드코스트,Gold Coast,-28.0167,153.4000,Australia/Brisbane,1
AU,뉴캐슬 AU,Newcastle AU,-32.9283,151.7817,Australia/Sydney,1
AU,캔버라,Canberra,-35.2809,149.1300,Australia/Sydney,1
AU,호바트,Hobart,-42.8821,147.3272,Australia/Hobart,1
AU,다윈,Darwin,-12.4634,130.8456,Australia/Darwin,1
AU,울런공,Wollongong,-34.4278,150.8931,Australia/Sydney,1
AU,질롱,Geelong,-38.1499,144.3617,Australia/Melbourne,1
AU,타운즈빌,Townsville,-19.2590,146.8169,Australia/Brisbane,1
AU,케언즈,Cairns,-16.9186,145.7781,Australia/Brisbane,1
NZ,오클랜드,Auckland,-36.8509,174.7645,,2
NZ,웰링턴,Wellington,-41.2865,174.7762,,2
NZ,크라이스트처치,Christchurch,-43.5321,172.6362,,2
NZ,해밀턴 NZ,Hamilton NZ,-37.7870,175.2793,,1
NZ,더니든,Dunedin,-45.8788,170.5028,,1
NZ,타우랑가,Tauranga,-37.6878,176.1651,,1
NZ,네이피어,Napier,-39.4928,176.9120,,1
PG,레이,Lae,-6.7155,146.9999,,1
FJ,라우토카,Lautoka,-17.6167,177.4667,,1
NC,누메아,Noumea,-22.2758,166.4580,,1
KZ,알마티,Almaty,43.2220,76.8512,Asia/Almaty,2
KZ,심켄트,Shymkent,42.3417,69.5901,Asia/Almaty,1
UZ,사마르칸트,Samarkand,39.6270,66.9750,,1
UZ,부하라,Bukhara,39.7681,64.4556,,1
"""

# Fix a few accidental non-ASCII slips if present.
CITIES = CITIES.replace("바рана시", "바라나시").replace("마라카ibo", "마라카이보")

EXTRA_COUNTRY = {
    "GA": ("가봉", "Gabon", "Africa/Libreville"),
}


def slug(text):
    out = []
    for ch in text.lower():
        if ch.isalnum():
            out.append(ch)
        elif out and out[-1] != "-":
            out.append("-")
    return "".join(out).strip("-")


def main():
    existing = json.loads(NODES.read_text(encoding="utf-8"))
    meta = {}
    for node in existing:
        meta.setdefault(node["isoA2"], (node["countryKo"], node["countryEn"], node["tz"]))
    meta.update(EXTRA_COUNTRY)
    seen_ids = {node["id"] for node in existing}
    merged = list(existing)
    added = 0
    skipped = 0
    for raw in CITIES.splitlines():
        line = raw.strip()
        if not line:
            continue
        iso, name_ko, name_en, lat, lng, tz, weight = [part.strip() for part in line.split(",")]
        if iso not in meta:
            skipped += 1
            continue
        country_ko, country_en, default_tz = meta[iso]
        node_id = iso.lower() + "-" + slug(name_en)
        if node_id in seen_ids:
            skipped += 1
            continue
        merged.append({
            "id": node_id,
            "isoA2": iso,
            "nameKo": name_ko,
            "nameEn": name_en,
            "countryKo": country_ko,
            "countryEn": country_en,
            "lat": float(lat),
            "lng": float(lng),
            "tz": tz or default_tz,
            "weight": int(weight),
        })
        seen_ids.add(node_id)
        added += 1
    NODES.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"before": len(existing), "added": added, "skipped": skipped, "after": len(merged)}))


if __name__ == "__main__":
    main()
