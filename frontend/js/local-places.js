/* ── 세종 지역에서 직접 고른 장소 ─────────────────────────────────
   관광공사·카카오맵이 놓치는 동네 가게와 공원을 손으로 정리한 목록이다.
   (음식점 19곳 · 개인 카페 20곳 · 관광명소 3곳)
   관광공사에 등록된 곳은 여기 두지 않는다 — 관광공사 자료를 쓴다.

   좌표는 카카오맵에서 미리 찾아 넣어 두었다. 앱을 켤 때마다 주소를
   좌표로 바꾸는 요청을 50번 넘게 보내면 목록이 느려지기 때문이다.

   이 목록은 관광공사·카카오맵 뒤에 붙는다. 같은 가게가 이미 그쪽에
   있으면 mergePlaceSources가 하나로 합쳐서 중복이 생기지 않는다.
   ────────────────────────────────────────────────────────────────*/
const CURATED_PLACES = [
    { id:'local-1', cat:'음식점', name:'안쉐프고기해물짬뽕', addr:'세종특별자치시 조치원읍 섭골길 51-21',
      lat:36.614775, lng:127.2857293, desc:'음식점 > 중식 > 중국요리', tel:'044-862-1236', placeUrl:'http://place.map.kakao.com/605853329', source:'local' },
    { id:'local-2', cat:'음식점', name:'안터반점', addr:'세종특별자치시 조치원읍 산책2길 45',
      lat:36.5950633, lng:127.3018834, desc:'음식점 > 중식', tel:'044-862-1126', placeUrl:'http://place.map.kakao.com/22379403', source:'local' },
    { id:'local-4', cat:'음식점', name:'스시애용', addr:'세종특별자치시 조치원읍 으뜸길 226',
      lat:36.6016101, lng:127.2968672, desc:'음식점 > 일식 > 초밥,롤', tel:'', placeUrl:'http://place.map.kakao.com/2044888581', source:'local' },
    { id:'local-5', cat:'음식점', name:'이바돔', addr:'세종특별자치시 조치원읍 새내11길 11',
      lat:36.6020792, lng:127.2973764, desc:'음식점 > 일식 > 돈까스,우동', tel:'044-865-2366', placeUrl:'http://place.map.kakao.com/17822503', source:'local' },
    { id:'local-6', cat:'음식점', name:'거부장', addr:'세종특별자치시 조치원읍 조치원로 58-1',
      lat:36.60219, lng:127.3031294, desc:'음식점 > 한식 > 육류,고기', tel:'044-862-6070', placeUrl:'http://place.map.kakao.com/10131511', source:'local' },
    { id:'local-7', cat:'음식점', name:'아토즈인터내셔널', addr:'세종특별자치시 연기면 눌왕길 21',
      lat:36.5429867, lng:127.2545721, desc:'서비스,산업 > 기업', tel:'', placeUrl:'http://place.map.kakao.com/906936102', source:'local' },
    { id:'local-8', cat:'음식점', name:'홍대감숯불갈비', addr:'세종특별자치시 조치원읍 큰말6길 2',
      lat:36.5972222, lng:127.2903919, desc:'음식점 > 한식 > 육류,고기 > 갈비', tel:'044-866-2299', placeUrl:'http://place.map.kakao.com/16625777', source:'local' },
    /* local-10 굴이야기 반석본점 · local-11 무봉리토종순대국 노은점 —
       둘 다 대전 유성구라 세종시 밖이어서 뺐다. */
    { id:'local-12', cat:'음식점', name:'황바우숯불갈비', addr:'세종특별자치시 조치원읍 큰말2길 1',
      lat:36.5953448, lng:127.2890304, desc:'음식점 > 한식 > 육류,고기 > 갈비', tel:'044-864-6692', placeUrl:'http://place.map.kakao.com/1906724549', source:'local' },
    { id:'local-13', cat:'음식점', name:'기똥찬구이집', addr:'세종특별자치시 조치원읍 이화로 32',
      lat:36.5923225, lng:127.2876199, desc:'음식점 > 한식 > 육류,고기', tel:'', placeUrl:'', source:'local' },
    { id:'local-14', cat:'음식점', name:'탱이네빙수집', addr:'세종특별자치시 다정중앙로 20',
      lat:36.4931953, lng:127.2494112, desc:'음식점 > 카페 > 테마카페 > 디저트카페', tel:'', placeUrl:'http://place.map.kakao.com/1356418474', source:'local' },
    { id:'local-15', cat:'음식점', name:'양평칼국수 부강점', addr:'세종특별자치시 부강면 부강외천로 76',
      lat:36.5263977, lng:127.3755747, desc:'음식점 > 한식 > 국수', tel:'044-863-7800', placeUrl:'http://place.map.kakao.com/1039627639', source:'local' },
    { id:'local-16', cat:'음식점', name:'신비면옥 조치원점', addr:'세종특별자치시 조치원읍 문화길 29',
      lat:36.6021761, lng:127.2895052, desc:'음식점 > 한식', tel:'0507-2094-1545', placeUrl:'http://place.map.kakao.com/193655859', source:'local' },
    { id:'local-17', cat:'음식점', name:'두리감자탕닭도리탕 세종본점', addr:'세종특별자치시 조치원읍 행복1길 11',
      lat:36.6021623, lng:127.2911078, desc:'음식점 > 한식 > 감자탕', tel:'044-862-0913', placeUrl:'http://place.map.kakao.com/11148917', source:'local' },
    { id:'local-18', cat:'음식점', name:'포레스트오늘숲 세종조치원점', addr:'세종특별자치시 조치원읍 도장말길 45',
      lat:36.591214, lng:127.2963815, desc:'음식점 > 아시아음식 > 동남아음식 > 베트남음식', tel:'070-4070-6678', placeUrl:'http://place.map.kakao.com/2128964257', source:'local' },
    { id:'local-20', cat:'음식점', name:'덕윤당', addr:'세종특별자치시 조치원읍 으뜸길 197',
      lat:36.6003225, lng:127.296831, desc:'음식점 > 일식', tel:'', placeUrl:'http://place.map.kakao.com/380251220', source:'local' },
    { id:'local-21', cat:'음식점', name:'몽마르뜨', addr:'세종특별자치시 조치원읍 조치원로 31',
      lat:36.6017345, lng:127.3000876, desc:'음식점 > 일식 > 돈까스,우동', tel:'044-862-3311', placeUrl:'http://place.map.kakao.com/10332865', source:'local' },
    { id:'local-22', cat:'음식점', name:'장짜장', addr:'세종특별자치시 조치원읍 내창2길 11-1',
      lat:36.6070687, lng:127.2893737, desc:'음식점 > 중식', tel:'044-868-8897', placeUrl:'http://place.map.kakao.com/727102865', source:'local' },
    { id:'local-23', cat:'음식점', name:'장원갑칼국수 세종본점', addr:'세종특별자치시 조치원읍 허만석1로 32',
      lat:36.5858284, lng:127.295429, desc:'음식점 > 한식', tel:'044-715-5711', placeUrl:'http://place.map.kakao.com/1292732948', source:'local' },
    { id:'local-24', cat:'음식점', name:'석기정부대찌개', addr:'세종특별자치시 조치원읍 조치원3길 30-1',
      lat:36.6028861, lng:127.2986838, desc:'음식점 > 한식 > 찌개,전골', tel:'044-863-4747', placeUrl:'http://place.map.kakao.com/10491478', source:'local' },
    { id:'local-25', cat:'카페', name:'아쌍트 베이커리', addr:'세종특별자치시 새롬중앙로 33',
      lat:36.4840953, lng:127.2516139, desc:'음식점 > 간식 > 제과,베이커리', tel:'', placeUrl:'http://place.map.kakao.com/2052593394', source:'local' },
    { id:'local-26', cat:'카페', name:'키너바웃커피', addr:'세종특별자치시 노을3로 101',
      lat:36.4799327, lng:127.2534138, desc:'음식점 > 카페', tel:'', placeUrl:'http://place.map.kakao.com/549683506', source:'local' },
    { id:'local-27', cat:'카페', name:'팡쇼과자점', addr:'세종특별자치시 노을3로 25',
      lat:36.4810421, lng:127.2592369, desc:'음식점 > 간식 > 제과,베이커리', tel:'044-865-0402', placeUrl:'http://place.map.kakao.com/1144018876', source:'local' },
    { id:'local-28', cat:'카페', name:'에어포트327', addr:'세종특별자치시 대평3길 18',
      lat:36.4736878, lng:127.274934, desc:'음식점 > 양식', tel:'', placeUrl:'http://place.map.kakao.com/2074313489', source:'local' },
    { id:'local-29', cat:'카페', name:'엔틱보꼬', addr:'세종특별자치시 대평로 87',
      lat:36.4744516, lng:127.2758606, desc:'음식점 > 카페', tel:'', placeUrl:'http://place.map.kakao.com/1008433391', source:'local' },
    { id:'local-30', cat:'카페', name:'히피', addr:'세종특별자치시 금남면 용포로 94-1',
      lat:36.4670437, lng:127.2818034, desc:'음식점 > 카페', tel:'0502-5553-7759', placeUrl:'http://place.map.kakao.com/533241864', source:'local' },
    { id:'local-32', cat:'카페', name:'로흐뚜', addr:'세종특별자치시 조치원읍 은행나무1길 32',
      lat:36.590036, lng:127.2928011, desc:'음식점 > 카페', tel:'044-867-9333', placeUrl:'http://place.map.kakao.com/148030967', source:'local' },
    { id:'local-33', cat:'카페', name:'스텔라온커피', addr:'세종특별자치시 시청대로 213',
      lat:36.4836265, lng:127.2935507, desc:'음식점 > 카페', tel:'', placeUrl:'http://place.map.kakao.com/853412537', source:'local' },
    { id:'local-34', cat:'카페', name:'오투커피', addr:'세종특별자치시 금남면 금남구즉로 386',
      lat:36.4801971, lng:127.3182387, desc:'음식점 > 카페', tel:'', placeUrl:'', source:'local' },
    { id:'local-35', cat:'카페', name:'카페 노호', addr:'세종특별자치시 부강면 금강자전거길 13020',
      lat:36.4935304, lng:127.3957811, desc:'음식점 > 카페', tel:'0507-1482-2833', placeUrl:'http://place.map.kakao.com/1747098177', source:'local' },
    { id:'local-36', cat:'카페', name:'오프사이드', addr:'세종특별자치시 장군면 장척로 274',
      lat:36.4890654, lng:127.1957519, desc:'음식점 > 카페', tel:'010-7704-4660', placeUrl:'http://place.map.kakao.com/486079638', source:'local' },
    { id:'local-37', cat:'카페', name:'달뜸', addr:'세종특별자치시 장군면 대교양달뜸길 7',
      lat:36.5102901, lng:127.2172589, desc:'음식점 > 카페', tel:'044-715-5242', placeUrl:'http://place.map.kakao.com/1644610411', source:'local' },
    { id:'local-38', cat:'카페', name:'온팥', addr:'세종특별자치시 조치원읍 문화길 7',
      lat:36.6001478, lng:127.2898183, desc:'음식점 > 카페', tel:'', placeUrl:'http://place.map.kakao.com/1645667264', source:'local' },
    { id:'local-39', cat:'카페', name:'예가807 BAKE CAFE', addr:'세종특별자치시 조치원읍 문화2길 64',
      lat:36.6021176, lng:127.2890959, desc:'음식점 > 카페 > 테마카페 > 디저트카페', tel:'044-863-0588', placeUrl:'http://place.map.kakao.com/1745749947', source:'local' },
    { id:'local-40', cat:'카페', name:'사실빙 세종새롬점', addr:'세종특별자치시 새롬중앙로 63',
      lat:36.4865349, lng:127.2502525, desc:'음식점 > 카페 > 테마카페 > 디저트카페 > 사실빙', tel:'070-5100-6056', placeUrl:'http://place.map.kakao.com/166871643', source:'local' },
    { id:'local-41', cat:'카페', name:'모디스트임팩트', addr:'세종특별자치시 조치원읍 으뜸길 233',
      lat:36.6019435, lng:127.2965343, desc:'음식점 > 카페 > 커피전문점', tel:'044-863-4696', placeUrl:'http://place.map.kakao.com/1671702958', source:'local' },
    { id:'local-42', cat:'카페', name:'화이트리에 세종점', addr:'세종특별자치시 새롬중앙로 64',
      lat:36.4866406, lng:127.2510006, desc:'음식점 > 간식 > 제과,베이커리 > 화이트리에', tel:'0507-1445-8075', placeUrl:'http://place.map.kakao.com/1025931350', source:'local' },
    { id:'local-43', cat:'카페', name:'테라로사커피 세종점', addr:'세종특별자치시 가름로 143',
      lat:36.4994318, lng:127.2564296, desc:'음식점 > 카페 > 커피전문점', tel:'1668-2764', placeUrl:'http://place.map.kakao.com/1492662278', source:'local' },
    { id:'local-44', cat:'카페', name:'프랭크커핀바 세종점', addr:'세종특별자치시 나성북1로 23',
      lat:36.4915982, lng:127.2588513, desc:'음식점 > 카페', tel:'0507-1429-2059', placeUrl:'http://place.map.kakao.com/1130293739', source:'local' },
    { id:'local-45', cat:'카페', name:'오소리 파이클럽', addr:'세종특별자치시 나성북1로 12',
      lat:36.491067, lng:127.2573875, desc:'음식점 > 카페 > 테마카페 > 디저트카페', tel:'070-7543-6497', placeUrl:'http://place.map.kakao.com/1466111932', source:'local' },
    { id:'local-48', cat:'관광명소', name:'제천뜰근린공원', addr:'세종특별자치시 종촌동 676',
      lat:36.5036417, lng:127.2480494, desc:'여행 > 공원 > 도시근린공원', tel:'', placeUrl:'http://place.map.kakao.com/401692981', source:'local' },
    { id:'local-50', cat:'관광명소', name:'신안저수지', addr:'세종특별자치시 조치원읍 신안리 406',
      lat:36.6134938, lng:127.2810991, desc:'여행 > 관광,명소 > 저수지', tel:'', placeUrl:'http://place.map.kakao.com/8399543', source:'local' },
    { id:'local-52', cat:'관광명소', name:'수원지공원', addr:'세종특별자치시 조치원읍 수원지길 49',
      lat:36.6064468, lng:127.300659, desc:'여행 > 관광,명소 > 공원', tel:'', placeUrl:'', source:'local' },
];

/* 카테고리별로 꺼내 쓴다. cat 값: '음식점' | '카페' | '관광명소' */
function curatedPlaces(...cats) {
    return CURATED_PLACES.filter(p => cats.includes(p.cat))
                         .map(p => ({ ...p }));   // 원본이 바뀌지 않도록 복사해서 준다
}
