const {reply,parseBody,authorize}=require('./lib/request-security.cjs');
const {instructions,normalize}=require('./lib/sales-receipt.cjs');
const {normalizeReceiptImage}=require('./lib/validated-image.cjs');
const { blockExternalService } = require("./lib/manee-environment.cjs");
// Netlify Function: 정산표 사진을 Claude Vision으로 읽어서 숫자를 뽑아줘요.
// 이 파일은 서버(넷리파이) 쪽에서만 실행돼요. API 키가 여기 있어도
// 사용자 브라우저에는 절대 노출되지 않아요.

exports.handler = async function(event) {
  const blocked = blockExternalService();
  if (blocked) return blocked;
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let body;try{body=parseBody(event,4300000);}catch(e){return reply(e.status||400,'잘못된 요청이에요.');}
  const permission=await authorize(event,body,'read-receipt');if(permission.response)return permission.response;
  const apiKey=process.env.ANTHROPIC_API_KEY;if(!apiKey)return reply(503,'서비스를 준비 중이에요.');

  let normalized;
  try { normalized = await normalizeReceiptImage(body.base64Data, body.mediaType); }
  catch { return reply(400, '이미지를 읽을 수 없어요. JPG·PNG·WebP 사진을 다시 선택해 주세요.'); }
  const { base64Data, mediaType } = normalized;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(25000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01"
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 500,
        system: instructions,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64Data } },
            { type: "text", text: "이 정산표 사진에서 위에 설명한 필드들을 JSON으로 뽑아줘." }
          ]
        }]
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return {
        statusCode: 502,
        body: JSON.stringify({ error: "외부 서비스 응답을 확인하지 못했어요. 잠시 후 다시 시도해 주세요." })
      };
    }

    const textBlock = (data.content || []).find(b => b.type === "text");
    if (!textBlock) {
      return { statusCode: 200, body: JSON.stringify({ result: null }) };
    }

    const cleaned = textBlock.text.replace(/```json|```/g, "").trim();
    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (e) {
      return { statusCode: 200, body: JSON.stringify({ result: null }) };
    }

    return { statusCode: 200, body: JSON.stringify({ result: normalize(parsed) }) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: "서버 오류가 발생했어요." }) };
  }
};

