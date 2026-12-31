# 붙여 넣다 따라 들어온 빈칸·줄바꿈을 떼어 낸다
for n in ASC_KEY_ID ASC_ISSUER_ID TEAM_ID BUNDLE_ID; do export "$n=$(printenv "$n" | tr -d '[:space:]')"; done
