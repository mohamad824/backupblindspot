export const GRAPH_QUERY=`query backupblindspot_ownerContext($userId: ID!) {
 echo(myString: "backupblindspot")
 atlassianUserInTeams(userId: $userId, first: 25){edges{node{__typename ... on AtlassianTeam{id displayName}}}pageInfo{hasNextPage}}
 atlassianUserGoalsAndProjects(userId: $userId, first: 25){edges{node{__typename ... on AtlassianGoal{id name key} ... on AtlassianProject{id name key}}}pageInfo{hasNextPage}}}`;
export function parseGraph(json){const d=json?.data??json;const errs=(json?.errors??[]).map(e=>e?.message??String(e));
 if(d?.echo!=='backupblindspot')throw new Error(`Teamwork Graph echo missing${errs.length?': '+errs.join('; '):''}`);
 const te=d?.atlassianUserInTeams?.edges,ge=d?.atlassianUserGoalsAndProjects?.edges;
 if(!Array.isArray(te)||!Array.isArray(ge))throw new Error('incomplete Teamwork Graph response: edges missing');
 return{teams:te.map(e=>e?.node?.displayName??e?.node?.id).filter(Boolean),
 goals:ge.map(e=>e?.node?.key?`${e.node.name} (${e.node.key})`:e?.node?.name??e?.node?.id).filter(Boolean)};}
export async function fetchOwnerContext(req,accountId){
 if(!accountId)return{status:'not-configured',teams:[],goals:[],note:'No accountId for Teamwork Graph.'};
 try{const res=await req(GRAPH_QUERY,{userId:`ari:cloud:identity::user/${accountId}`});
 const json=typeof res?.json==='function'?await res.json():res;const{teams,goals}=parseGraph(json);
 if(!teams.length&&!goals.length)return{status:'empty',teams,goals,note:'Graph readable, no team/goal linked.'};
 return{status:'ok',teams,goals,note:`${teams.length} team(s), ${goals.length} goal(s)/project(s) linked.`};}
 catch(e){return{status:'unreachable',teams:[],goals:[],note:`Teamwork Graph unreadable: ${e.message}`};}
}
export const formatGraphContext=c=>`Teamwork Graph [${c.status}]: ${c.note}`+
 (c.teams.length?` Teams: ${c.teams.join(', ')}.`:'')+(c.goals.length?` Goals/projects: ${c.goals.join(', ')}.`:'');
