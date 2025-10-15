/**
 * Helper function to run AI with tool calling support
 */
async function runWithTools(ai, model, { messages, tools }) {
  const maxIterations = 5;
  let iterations = 0;
  const toolsUsed = [];

  // Convert tools to OpenAI format
  const toolDefinitions = tools.map(tool => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  }));

  let lastResponse = null;

  while (iterations < maxIterations) {
    iterations++;
    console.log(`Tool calling iteration ${iterations}`);

    // Call AI with current messages and tool definitions
    let response;
    try {
      response = await ai.run(model, {
        messages,
        tools: toolDefinitions,
      });
      console.log("AI response:", JSON.stringify(response, null, 2));
    } catch (error) {
      throw new Error(`AI API Error: ${error.message}`);
    }

    if (!response) {
      throw new Error("AI returned empty response");
    }

    lastResponse = response;

    // Check if AI wants to call a tool
    let toolCalls = response.tool_calls;

    // If model returns tool call as text instead of structured format, parse it
    if ((!toolCalls || toolCalls.length === 0) && response.response) {
      const responseText = response.response;
      // Try to parse JSON tool call from response text
      const jsonMatch = responseText.match(/\{[^}]*"name":\s*"([^"]+)"[^}]*"arguments":\s*(\{[^}]*\})\s*\}/);
      if (jsonMatch) {
        console.log("Detected tool call in response text, parsing manually");
        const toolName = jsonMatch[1];
        let toolArgs = {};
        try {
          toolArgs = JSON.parse(jsonMatch[2]);
        } catch (e) {
          console.error("Failed to parse tool arguments:", e);
        }
        toolCalls = [{
          id: `call_${Date.now()}`,
          name: toolName,
          'arguments': toolArgs
        }];
      }
    }

    if (!toolCalls || toolCalls.length === 0) {
      console.log("No more tool calls, returning final response");
      return {
        response: response.response || JSON.stringify(response),
        toolsUsed
      };
    }

    console.log(`AI wants to call ${toolCalls.length} tool(s)`);

    // Add assistant's response with tool calls to messages
    messages.push({
      role: "assistant",
      content: response.response || "",
      tool_calls: toolCalls
    });

    // Execute all tool calls
    for (const toolCall of toolCalls) {
      const functionName = toolCall.function?.name || toolCall.name;
      const functionArgsRaw = toolCall.function?.arguments || toolCall['arguments'];
      const toolCallId = toolCall.id || `call_${Date.now()}`;

      if (!functionName) {
        console.error("Invalid tool call:", toolCall);
        continue;
      }

      console.log(`Calling tool: ${functionName}`);
      toolsUsed.push(functionName);

      const tool = tools.find(t => t.name === functionName);

      if (tool) {
        try {
          const args = typeof functionArgsRaw === 'string'
            ? JSON.parse(functionArgsRaw || "{}")
            : functionArgsRaw || {};

          console.log(`Executing tool: ${functionName} with args:`, JSON.stringify(args));
          const result = await tool.function(args);
          console.log(`Tool ${functionName} returned:`, JSON.stringify(result).substring(0, 200));

          // Add tool result to messages
          messages.push({
            role: "tool",
            tool_call_id: toolCallId,
            name: functionName,
            content: JSON.stringify(result)
          });
        } catch (error) {
          console.error(`Tool ${functionName} error:`, error);
          messages.push({
            role: "tool",
            tool_call_id: toolCallId,
            name: functionName,
            content: JSON.stringify({ error: error.message })
          });
        }
      } else {
        console.error("Tool not found:", functionName);
      }
    }

    // After executing tools, add instruction to generate final response without more tool calls
    messages.push({
      role: "user",
      content: "Now provide your final answer based on the tool results. Do NOT call any more tools."
    });
  }

  console.log("Max iterations reached, returning last response");
  return {
    response: lastResponse?.response || "Maximum iterations reached. The AI could not complete the request.",
    toolsUsed
  };
}

function splitIntoChunks(text, chunkSize = 500) {
  const chunks = [];
  const cleanText = text.replace(/\r\n/g, '\n').trim();
  const paragraphs = cleanText.split('\n\n');
  let currentChunk = '';

  for (const paragraph of paragraphs) {
    if (currentChunk.length + paragraph.length > chunkSize && currentChunk.length > 0) {
      chunks.push(currentChunk.trim());
      currentChunk = paragraph;
    } else {
      currentChunk += (currentChunk ? '\n\n' : '') + paragraph;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks;
}

async function processDocuments(env) {
  const stats = { processed: 0, chunks: 0, errors: [] };

  const list = await env.DOCUMENTS.list();
  if (list.objects.length === 0) return stats;

  for (const object of list.objects) {
    try {
      const file = await env.DOCUMENTS.get(object.key);
      if (!file) continue;

      const text = await file.text();
      const chunks = splitIntoChunks(text, 500);

      for (let i = 0; i < chunks.length; i++) {
        try {
          const embedding = await env.AI.run('@cf/baai/bge-base-en-v1.5', { text: chunks[i] });
          const truncatedText = chunks[i].length > 1000 ? chunks[i].substring(0, 1000) + '...' : chunks[i];

          await env.VECTORIZE.upsert([{
            id: `${object.key}-chunk-${i}`,
            values: embedding.data[0],
            metadata: {
              source: object.key,
              text: truncatedText,
              chunkIndex: i,
              totalChunks: chunks.length,
              processedAt: new Date().toISOString()
            }
          }]);

          stats.chunks++;
        } catch (error) {
          stats.errors.push(`Failed chunk ${i} of ${object.key}: ${error instanceof Error ? error.message : 'Unknown'}`);
        }
      }

      stats.processed++;
    } catch (error) {
      stats.errors.push(`Failed ${object.key}: ${error instanceof Error ? error.message : 'Unknown'}`);
    }
  }

  return stats;
}

/**
 * Search the company knowledge base using Vectorize semantic search
 */
async function searchKnowledgeBase({ query }, env) {
  console.log(`Searching knowledge base for: ${query}`);

  if (!env?.VECTORIZE) {
    console.error('Vectorize not configured');
    return {
      found: false,
      message: "Knowledge base not configured. Please run setup-rag.sh to create the Vectorize index and upload documents."
    };
  }

  // Generate embedding for the query using Cloudflare AI
  console.log('Generating embedding for query...');
  const queryEmbedding = await env.AI.run('@cf/baai/bge-base-en-v1.5', {
    text: query
  });

  // Search Vectorize for similar content
  console.log('Searching Vectorize index...');
  const results = await env.VECTORIZE.query(queryEmbedding.data[0], {
    topK: 3,  // Get top 3 most relevant chunks
    returnMetadata: true
  });

  if (results.matches.length === 0) {
    return {
      found: false,
      message: "No relevant information found in the knowledge base. Please upload documents to R2 and process them first."
    };
  }

  // Return the relevant chunks with source attribution
  console.log(`Found ${results.matches.length} relevant chunks`);
  return {
    found: true,
    results: results.matches.map(match => ({
      source: match.metadata?.source || 'unknown',
      content: match.metadata?.text || '',
      score: match.score,
      chunkIndex: match.metadata?.chunkIndex
    }))
  };
}

/**
 * Get users from D1 database
 */
async function getActiveUsers(
  { limit = 10, department, status = 'active' },
  env
) {
  console.log(`Getting users (status: ${status}, limit: ${limit}, department: ${department || 'all'})`);

  if (env?.DB) {
    try {
      let query = "SELECT * FROM users WHERE status = ?";
      const params = [status];

      if (department) {
        query += ' AND department = ?';
        params.push(department);
      }

      query += ' ORDER BY lastSeen DESC LIMIT ?';
      params.push(limit);

      console.log(`Executing D1 query: ${query}`);
      console.log(`Query params:`, params);
      const result = await env.DB.prepare(query).bind(...params).all();

      console.log(`D1 returned ${result.results.length} users`);
      return {
        source: "database",
        count: result.results.length,
        users: result.results,
      };
    } catch (error) {
      console.error('Database error:', error);
      throw new Error(`Failed to fetch users from database: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  throw new Error('Database not configured. Please check your D1 database binding.');
}

/**
 * Get current weather for a city using OpenWeatherMap API (real-time data)
 */
async function getCurrentWeather(
  { city, country },
  env
) {
  console.log(`Getting weather for: ${city}${country ? ', ' + country : ''}`);

  // Get API key from environment (set via wrangler secret put)
  const apiKey = env.OPENWEATHER_API_KEY;

  if (!apiKey) {
    return {
      error: true,
      message: "OpenWeatherMap API key not configured. Please run: wrangler secret put OPENWEATHER_API_KEY"
    };
  }

  if (!city) {
    return {
      error: true,
      message: "Please specify a city for weather information."
    };
  }

  try {
    // Build query with optional country code
    const query = country ? `${city},${country}` : city;
    const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(query)}&appid=${apiKey}&units=metric`;

    // Get current weather from OpenWeatherMap API
    const weatherResponse = await fetch(weatherUrl);

    if (!weatherResponse.ok) {
      const errorData = await weatherResponse.json();
      return {
        error: true,
        message: errorData.message || `City "${city}" not found. Please check the spelling or try a different city.`
      };
    }

    const weatherData = await weatherResponse.json();

    // Convert Unix timestamp to ISO string
    const timestamp = new Date(weatherData.dt * 1000).toISOString();
    const sunrise = new Date(weatherData.sys.sunrise * 1000).toLocaleTimeString();
    const sunset = new Date(weatherData.sys.sunset * 1000).toLocaleTimeString();

    return {
      location: {
        name: weatherData.name,
        country: weatherData.sys.country,
        coordinates: {
          latitude: weatherData.coord.lat,
          longitude: weatherData.coord.lon
        },
        timezone: weatherData.timezone
      },
      current: {
        temperature: Math.round(weatherData.main.temp * 10) / 10,
        temperature_unit: "°C",
        feels_like: Math.round(weatherData.main.feels_like * 10) / 10,
        temp_min: Math.round(weatherData.main.temp_min * 10) / 10,
        temp_max: Math.round(weatherData.main.temp_max * 10) / 10,
        humidity: weatherData.main.humidity,
        humidity_unit: "%",
        pressure: weatherData.main.pressure,
        pressure_unit: "hPa",
        visibility: weatherData.visibility / 1000, // Convert to km
        visibility_unit: "km",
        wind_speed: Math.round(weatherData.wind.speed * 3.6 * 10) / 10, // Convert m/s to km/h
        wind_speed_unit: "km/h",
        wind_direction: weatherData.wind.deg,
        clouds: weatherData.clouds.all,
        clouds_unit: "%",
        description: weatherData.weather[0].description,
        main: weatherData.weather[0].main,
        icon: weatherData.weather[0].icon,
        icon_url: `https://openweathermap.org/img/wn/${weatherData.weather[0].icon}@2x.png`
      },
      sun: {
        sunrise: sunrise,
        sunset: sunset
      },
      timestamp: timestamp,
      source: "OpenWeatherMap API (Real-time)"
    };
  } catch (error) {
    console.error('Weather API error:', error);
    return {
      error: true,
      message: `Failed to fetch weather data: ${error instanceof Error ? error.message : 'Unknown error'}`
    };
  }
}

/**
 * Main Worker handler
 */
export default {
  async fetch(request, env) {
    // CORS headers for browser testing
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      const url = new URL(request.url);

      // Special endpoint: Process documents and create embeddings
      if (url.pathname === '/process-docs') {
        const stats = await processDocuments(env);
        return new Response(JSON.stringify({
          success: stats.errors.length === 0,
          message: 'Document processing complete',
          stats: stats
        }, null, 2), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      // Get query from request
      let userQuery;

      if (request.method === 'POST') {
        const body = await request.json();
        userQuery = body.query;
      } else {
        userQuery = url.searchParams.get('query') || 'Show me the active users';
      }

      console.log(`Processing query: ${userQuery}`);

      const model = "@cf/meta/llama-3.1-8b-instruct";

      // Use AI tool calling to process the query
      const result = await runWithTools(env.AI, model, {
        messages: [
          {
            role: "system",
            content: "You are a helpful assistant with access to specific tools. IMPORTANT RULES:\n\n1. For general knowledge questions (like 'what is X?', 'explain Y', 'how does Z work'), answer directly from your training. DO NOT call searchKnowledgeBase.\n\n2. ONLY call searchKnowledgeBase for company-specific queries about internal policies, procedures, or documents.\n\n3. When displaying user lists, format them as: 'Name (email)' only.\n\n4. Use getCurrentWeather ONLY for weather queries.\n\n5. Use getActiveUsers ONLY for user/employee queries."
          },
          { role: "user", content: userQuery }
        ],
        tools: [
          {
            name: "getCurrentWeather",
            description: "Gets real-time weather data for a city. Use this when the user asks about weather, temperature, climate, or atmospheric conditions.",
            parameters: {
              type: "object",
              properties: {
                city: {
                  type: "string",
                  description: "The city name (e.g., 'London', 'Mumbai', 'New York')"
                },
                country: {
                  type: "string",
                  description: "Optional country code for better accuracy (e.g., 'US', 'UK', 'IN')"
                }
              },
              required: ["city"]
            },
            function: async (args) => getCurrentWeather(args, env)
          },
          {
            name: "getActiveUsers",
            description: "Gets users from the database based on their status. Use this when the user asks about users, employees, team members, or staff. Can get active, inactive, or any other status.",
            parameters: {
              type: "object",
              properties: {
                status: {
                  type: "string",
                  description: "User status to filter by (e.g., 'active', 'inactive'). Default is 'active'."
                },
                limit: {
                  type: "number",
                  description: "Maximum number of users to return (default: 10)"
                },
                department: {
                  type: "string",
                  description: "Filter by department name (e.g., 'Engineering', 'Marketing')"
                }
              },
              required: []
            },
            function: async (args) => getActiveUsers(args, env)
          },
          {
            name: "searchKnowledgeBase",
            description: "Searches the company-specific knowledge base. ONLY use this for queries about company policies, internal procedures, company documentation, or company-specific information. DO NOT use this for general knowledge questions (like 'what is X?') - answer those directly from your training.",
            parameters: {
              type: "object",
              properties: {
                query: {
                  type: "string",
                  description: "The search query"
                }
              },
              required: ["query"]
            },
            function: async (args) => searchKnowledgeBase(args, env)
          }
        ]
      });

      // Return response
      return new Response(JSON.stringify({
        success: true,
        query: userQuery,
        response: result.response,
        toolsUsed: result.toolsUsed,
        model: model,
      }, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders
        }
      });

    } catch (error) {
      console.error('Error:', error);
      return new Response(JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      }, null, 2), {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders
        }
      });
    }
  }
};