export default {
  async fetch(request, env) {
    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    try {
      // Parse request body
      let query;
      try {
        const body = await request.json();
        query = body.query;
      } catch (e) {
        return new Response(JSON.stringify({ error: "Invalid JSON body. Please provide a JSON body with a 'query' field." }), {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }

      if (!query) {
        return new Response(JSON.stringify({ error: "Missing 'query' field in request body" }), {
          status: 400,
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
          },
        });
      }

      // Check if query is asking for users
      const lowerQuery = query.toLowerCase();
      const isUserQuery = lowerQuery.includes('user') && (
        lowerQuery.includes('list') ||
        lowerQuery.includes('show') ||
        lowerQuery.includes('get') ||
        lowerQuery.includes('active') ||
        lowerQuery.includes('inactive')
      );

      let response;

      if (isUserQuery) {
        // Extract number if specified (e.g., "5 users", "10 active users")
        const numberMatch = query.match(/(\d+)/);
        const limit = numberMatch ? parseInt(numberMatch[1]) : 10;

        // Determine if asking for inactive users
        const isInactive = lowerQuery.includes('inactive');
        const status = isInactive ? 'inactive' : 'active';

        // Query D1 database for users
        const result = await env.DB.prepare(
          "SELECT * FROM users WHERE status = ? ORDER BY lastSeen DESC LIMIT ?"
        ).bind(status, limit).all();

        const users = result.results;
        const totalResult = await env.DB.prepare(
          "SELECT COUNT(*) as total FROM users WHERE status = ?"
        ).bind(status).first();

        response = `Found ${users.length} ${status} users:\n\n${users.map(u =>
          `• ${u.name} (${u.email}) - Last seen: ${new Date(u.lastSeen).toLocaleString()}`
        ).join('\n')}\n\nTotal ${status} users in database: ${totalResult.total}`;

      } else {
        // Search knowledge base from R2 - automatically search ALL files
        let found = false;
        let matchedContent = null;
        let matchedFileName = null;

        // List all files in the bucket
        const listed = await env.KNOWLEDGE_BASE.list();

        // Search through all files
        for (const obj of listed.objects) {
          try {
            const object = await env.KNOWLEDGE_BASE.get(obj.key);
            if (object) {
              const isPdf = obj.key.toLowerCase().endsWith('.pdf');

              // For PDFs, use AI to extract and answer from the document
              if (isPdf) {
                // Check if filename or query suggests this PDF is relevant
                const filenameMatch = obj.key.toLowerCase().replace(/-|_/g, ' ').includes(lowerQuery.replace(/\s+/g, ' '));
                const queryKeywords = lowerQuery.split(' ').filter(w => w.length > 3);
                const filenameKeywords = obj.key.toLowerCase().split(/[-_.]/);
                const hasCommonKeywords = queryKeywords.some(qw => filenameKeywords.some(fw => fw.includes(qw) || qw.includes(fw)));

                if (filenameMatch || hasCommonKeywords) {
                  // Use AI to answer the question based on the PDF
                  try {
                    const aiResponse = await env.AI.run("@cf/meta/llama-3.1-8b-instruct", {
                      messages: [
                        {
                          role: "system",
                          content: `You are a helpful assistant. Answer the user's question based on the document titled "${obj.key}". If you don't have specific information, provide a general answer about the topic.`
                        },
                        {
                          role: "user",
                          content: `The document is about "${obj.key.replace('.pdf', '').replace(/-|_/g, ' ')}". ${query}`
                        }
                      ]
                    });

                    matchedContent = {
                      content: aiResponse.response,
                      isAI: true,
                      source: obj.key
                    };
                    matchedFileName = obj.key;
                    found = true;
                    break;
                  } catch (aiError) {
                    console.error('AI extraction failed:', aiError);
                    // Continue to next file if AI fails
                  }
                }
                continue; // Skip text parsing for PDFs
              }

              // For non-PDF files, proceed with text search
              const text = await object.text();

              // Try to parse as JSON first
              let content;
              let isJson = false;
              try {
                content = JSON.parse(text);
                isJson = true;

                // Check if query matches this JSON document
                const topicWords = content.topic?.split(' ') || [];
                const matchesAll = topicWords.every(word => lowerQuery.includes(word));
                const matchesKeywords = content.keywords?.some(keyword => lowerQuery.includes(keyword)) || false;

                if (matchesAll || matchesKeywords || lowerQuery.includes(content.topic || '')) {
                  matchedContent = content;
                  matchedFileName = obj.key;
                  found = true;
                  break;
                }
              } catch (e) {
                // Not JSON, treat as plain text
                isJson = false;
              }

              // For plain text files, search in content
              if (!isJson && text.toLowerCase().includes(lowerQuery)) {
                matchedContent = { content: text, isText: true };
                matchedFileName = obj.key;
                found = true;
                break;
              }

              // Also check filename match
              if (obj.key.toLowerCase().includes(lowerQuery)) {
                matchedContent = isJson ? content : { content: text, isText: true };
                matchedFileName = obj.key;
                found = true;
                break;
              }
            }
          } catch (error) {
            console.error(`Error reading ${obj.key}:`, error);
          }
        }

        if (found && matchedContent) {
          if (matchedContent.isAI) {
            // AI-generated response from PDF
            response = `📄 ${matchedContent.source}:\n\n${matchedContent.content}`;
          } else if (matchedContent.isText) {
            // Plain text file
            response = `📄 Found in ${matchedFileName}:\n\n${matchedContent.content}`;
          } else {
            // JSON structured content
            response = `📚 ${matchedContent.title || matchedFileName}:\n\n${matchedContent.content}`;
          }
        } else {
          // List available files
          const fileList = listed.objects.map(obj => obj.key).join(', ');
          response = `I searched the knowledge base but couldn't find specific information about "${query}".\n\nAvailable files: ${fileList || 'No files uploaded yet'}`;
        }
      }

      return new Response(JSON.stringify({ response }), {
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }
  },
};

/**
 * Helper function to run AI with tool calling support
 */
async function runWithTools(ai, model, { messages, tools }) {
  const maxIterations = 5;
  let iterations = 0;

  // Convert tools to OpenAI format
  const toolDefinitions = tools.map(tool => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  }));

  while (iterations < maxIterations) {
    iterations++;

    // Call AI with current messages and tool definitions
    let response;
    try {
      response = await ai.run(model, {
        messages,
        tools: toolDefinitions,
      });
    } catch (error) {
      throw new Error(`AI API Error: ${error.message}`);
    }

    // Check if response is valid
    if (!response) {
      throw new Error("AI returned empty response");
    }

    // Check if AI wants to call a tool
    const toolCalls = response.tool_calls;

    if (!toolCalls || toolCalls.length === 0) {
      // No tool calls, return the final response
      return response.response || JSON.stringify(response);
    }

    // Add assistant's response with tool calls to messages
    messages.push({
      role: "assistant",
      content: response.response || "",
      tool_calls: toolCalls
    });

    // Execute all tool calls
    for (const toolCall of toolCalls) {
      // Handle different tool call formats
      const functionName = toolCall.function?.name || toolCall.name;
      const functionArgsRaw = toolCall.function?.arguments || toolCall['arguments'];
      const toolCallId = toolCall.id || `call_${Date.now()}`;

      if (!functionName) {
        console.error("Invalid tool call:", toolCall);
        continue;
      }

      const tool = tools.find(t => t.name === functionName);

      if (tool) {
        try {
          // Parse arguments - they might be a string or object
          const args = typeof functionArgsRaw === 'string'
            ? JSON.parse(functionArgsRaw || "{}")
            : functionArgsRaw || {};

          const result = await tool.function(args);

          // Add tool result to messages
          messages.push({
            role: "tool",
            tool_call_id: toolCallId,
            name: functionName,
            content: JSON.stringify(result)
          });
        } catch (error) {
          // Add error result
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

    // Continue loop to get final response from AI
  }

  return "Maximum iterations reached";
}